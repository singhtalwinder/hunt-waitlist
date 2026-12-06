-- The PostgREST role times statements out at 8 seconds; these aggregates over a week to a year of postings can take longer,
-- and a function-level setting overrides it.
-- Insight reports are scoped to one country (the US) because most of Hunt's roles are there and pay, remote share and
-- mix are not comparable across countries. `p_country` is an ISO code; null means every country. Adding an argument
-- would create an overload next to the old function and make named-argument calls ambiguous, so the old ones are dropped.
drop function if exists public.insight_stats(timestamptz, timestamptz, jsonb, uuid[], timestamptz);
drop function if exists public.insight_friction(timestamptz, timestamptz, uuid[], timestamptz);
drop function if exists public.insight_snapshot(jsonb, uuid[]);

create or replace function public.insight_stats(
  p_from timestamptz,
  p_to timestamptz,
  p_rates jsonb,
  p_exclude uuid[] default '{}',
  p_cohort_before timestamptz default null,
  p_country text default null
)
returns jsonb
language sql stable security definer set search_path = public set statement_timeout = '120s' as $$
  -- MATERIALIZED: otherwise the planner re-runs the first-seen test for every job row instead of once per employer.
  with cohort as materialized (
    select c.id from public.companies c
     where c.status = 'active'
       and coalesce(c.industry, '') <> 'staffing'
       and not (c.id = any(p_exclude))
       and (p_cohort_before is null
            or exists (select 1 from public.jobs x where x.company_id = c.id and x.first_seen_at < p_cohort_before))
  ), j0 as (
    select jb.id, jb.company_id, jb.role_family, jb.seniority, jb.workplace, jb.countries, jb.skills, jb.title,
           c.industry, c.size_band, c.company_type, c.name as company, c.domain,
           case
             when (jb.salary_min is not null or jb.salary_max is not null)
              and jb.salary_currency is not null
              and (p_rates ->> upper(jb.salary_currency)) is not null
              and ((coalesce(jb.salary_min, jb.salary_max) + coalesce(jb.salary_max, jb.salary_min)) / 2.0)
                  / (p_rates ->> upper(jb.salary_currency))::numeric between 10000 and 1000000
             then ((coalesce(jb.salary_min, jb.salary_max) + coalesce(jb.salary_max, jb.salary_min)) / 2.0)
                  / (p_rates ->> upper(jb.salary_currency))::numeric
           end as sal_raw
      from public.jobs jb
      join cohort on cohort.id = jb.company_id
      join public.companies c on c.id = jb.company_id
     where jb.posted_at >= p_from and jb.posted_at < p_to
       and jb.in_region is distinct from false
       and (p_country is null or p_country = any(jb.countries))
  ), j1 as (
    -- One employer posting the same role in fifty places must not set the median: identical pay for the same title at
    -- one employer counts once...
    select j0.*,
           case when sal_raw is not null
                 and row_number() over (partition by company_id, lower(btrim(title)), round(sal_raw, -3) order by id) = 1
                then sal_raw end as sal1
      from j0
  ), j as (
    -- ...and one employer adds at most three pay figures per role family.
    select j1.*,
           case when sal1 is not null
                 and row_number() over (partition by company_id, role_family, (sal1 is not null) order by id) <= 3
                then sal1 end as sal
      from j1
  )
  select jsonb_build_object(
    'total', (select count(*) from j),
    'companies', (select count(distinct company_id) from j),
    'workplace', (select coalesce(jsonb_object_agg(workplace, n), '{}'::jsonb) from (select workplace, count(*) n from j group by 1) w),
    'salary', (select jsonb_build_object(
        'n', count(sal),
        'listed', count(sal_raw),
        'p25', round(percentile_cont(0.25) within group (order by sal)::numeric),
        'p50', round(percentile_cont(0.5) within group (order by sal)::numeric),
        'p75', round(percentile_cont(0.75) within group (order by sal)::numeric)) from j),
    'by_family', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', role_family, 'n', count(*), 'companies', count(distinct company_id),
               'remote', count(*) filter (where workplace = 'remote'),
               'salary_n', count(sal),
               'p25', round(percentile_cont(0.25) within group (order by sal)::numeric),
               'p50', round(percentile_cont(0.5) within group (order by sal)::numeric),
               'p75', round(percentile_cont(0.75) within group (order by sal)::numeric)) x
          from j where role_family is not null and role_family <> 'other'
         group by role_family order by count(*) desc limit 40) t),
    'by_country', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', country, 'n', count(*), 'companies', count(distinct company_id),
               'remote', count(*) filter (where workplace = 'remote'),
               'salary_n', count(sal),
               'p50', round(percentile_cont(0.5) within group (order by sal)::numeric)) x
          from j, unnest(j.countries) as country
         group by country order by count(*) desc limit 40) t),
    'by_industry', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', industry, 'n', count(*), 'companies', count(distinct company_id),
               'remote', count(*) filter (where workplace = 'remote'),
               'salary_n', count(sal),
               'p50', round(percentile_cont(0.5) within group (order by sal)::numeric)) x
          from j where industry is not null
         group by industry order by count(*) desc limit 30) t),
    'by_seniority', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', seniority, 'n', count(*), 'salary_n', count(sal),
               'p50', round(percentile_cont(0.5) within group (order by sal)::numeric)) x
          from j where seniority is not null group by seniority) t),
    'by_size_band', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', size_band, 'n', count(*)) x from j where size_band is not null group by size_band) t),
    'by_company_type', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', company_type, 'n', count(*)) x from j where company_type is not null group by company_type) t),
    'top_companies', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('id', company_id, 'name', company, 'domain', domain, 'n', count(*)) x
          from j group by company_id, company, domain order by count(*) desc limit 40) t),
    'top_skills', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', skill, 'n', count(*)) x
          from j, unnest(j.skills) as skill group by skill order by count(*) desc limit 60) t),
    'with_skills', (select count(*) from j where cardinality(skills) > 0),
    'top_titles', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', lower(btrim(title)), 'n', count(*), 'companies', count(distinct company_id)) x
          from j group by lower(btrim(title)) having count(*) >= 5 order by count(*) desc limit 100) t),
    'requirements', (select jsonb_build_object(
        'n', count(f.job_id),
        'visa_yes', count(*) filter (where f.visa_sponsorship = 'yes'),
        'visa_no', count(*) filter (where f.visa_sponsorship = 'no'),
        'edu_n', count(*) filter (where f.education is not null),
        'degree', count(*) filter (where f.education in ('bachelors', 'masters', 'phd')),
        'no_degree', count(*) filter (where f.education in ('none', 'high_school', 'vocational')),
        'years_n', count(f.years_min),
        'years_p50', round(percentile_cont(0.5) within group (order by f.years_min)::numeric, 1),
        'clearance', count(*) filter (where f.clearance = 'required'),
        'on_call', count(*) filter (where f.on_call)) from j join public.job_facts f on f.job_id = j.id)
  );
$$;

create or replace function public.insight_friction(
  p_from timestamptz,
  p_to timestamptz,
  p_exclude uuid[] default '{}',
  p_now timestamptz default now(),
  p_country text default null
)
returns jsonb
language sql stable security definer set search_path = public set statement_timeout = '120s' as $$
  with ok as (
    select c.id, c.name, c.domain, c.industry from public.companies c
      join public.company_sources s on s.company_id = c.id
     where c.status = 'active' and coalesce(c.industry, '') <> 'staffing' and not (c.id = any(p_exclude))
       and s.method <> 'workday'
  ), listed as (
    select jb.company_id, lower(btrim(jb.title)) as t, jb.title, jb.role_family, jb.countries, jb.posted_at
      from public.jobs jb join ok on ok.id = jb.company_id
     where jb.status = 'active' and jb.posted_at is not null and jb.posted_at <= p_now and jb.in_region is distinct from false
       and (p_country is null or p_country = any(jb.countries))
    union all
    select ll.company_id, lower(btrim(ll.title)), ll.title, ll.role_family, ll.countries, ll.posted_at
      from public.long_listed ll join ok on ok.id = ll.company_id
     where ll.ended_at is null and ll.posted_at <= p_now
       and (p_country is null or p_country = any(ll.countries))
  ), dup as (
    select company_id, t from listed group by company_id, t having count(*) >= 10
  ), stock as (
    select l.company_id, l.role_family, l.countries, l.posted_at,
           extract(epoch from (p_now - l.posted_at)) / 86400.0 as days
      from listed l
     where not exists (select 1 from dup d where d.company_id = l.company_id and d.t = l.t)
       and l.t !~* 'general application|talent (community|network|pool)|future opportunit|open application|speculative|expression of interest|join our'
  ), posted as (
    select jb.id, jb.posted_at, jb.role_family, jl.lineage_key
      from public.jobs jb
      join public.job_lineage jl on jl.job_id = jb.id
      join ok on ok.id = jb.company_id
     where jb.posted_at >= p_from and jb.posted_at < p_to
       and (p_country is null or p_country = any(jb.countries))
  ), relisted as (
    select p.role_family,
           exists (
             select 1 from public.job_lineage l2 join public.jobs j2 on j2.id = l2.job_id
              where l2.lineage_key = p.lineage_key and j2.id <> p.id
                and j2.posted_at < p.posted_at
                and j2.status = 'closed' and (j2.close_reason is null or j2.close_reason not like 'older_than_%')
                and j2.closed_at <= p.posted_at + interval '3 days'
           ) as again
      from posted p
  )
  select jsonb_build_object(
    'stock', (select jsonb_build_object(
        'n', count(*),
        'over30', count(*) filter (where days > 30),
        'over60', count(*) filter (where days > 60),
        'over90', count(*) filter (where days > 90),
        'p50_days', round(percentile_cont(0.5) within group (order by days)::numeric, 1)) from stock),
    'by_family', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', role_family, 'n', count(*),
               'over30', count(*) filter (where days > 30), 'over60', count(*) filter (where days > 60),
               'over90', count(*) filter (where days > 90),
               'p50_days', round(percentile_cont(0.5) within group (order by days)::numeric, 1)) x
          from stock where role_family is not null and role_family <> 'other'
         group by role_family having count(*) >= 20 order by count(*) desc limit 40) t),
    'by_country', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', country, 'n', count(*),
               'over30', count(*) filter (where days > 30), 'over60', count(*) filter (where days > 60),
               'p50_days', round(percentile_cont(0.5) within group (order by days)::numeric, 1)) x
          from stock, unnest(stock.countries) as country
         group by country having count(*) >= 20 order by count(*) desc limit 30) t),
    'by_industry', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('key', c.industry, 'n', count(*),
               'over30', count(*) filter (where s.days > 30), 'over60', count(*) filter (where s.days > 60),
               'p50_days', round(percentile_cont(0.5) within group (order by s.days)::numeric, 1)) x
          from stock s join public.companies c on c.id = s.company_id
         where c.industry is not null group by c.industry having count(*) >= 20 order by count(*) desc limit 30) t),
    'top_employers', (select coalesce(jsonb_agg(x order by (x ->> 'over60')::int desc), '[]'::jsonb) from (
        select jsonb_build_object('name', c.name, 'domain', c.domain, 'n', count(*),
               'over60', count(*) filter (where s.days > 60)) x
          from stock s join public.companies c on c.id = s.company_id
         group by c.id, c.name, c.domain having count(*) >= 10 and count(*) filter (where s.days > 60) >= 3
         order by count(*) filter (where s.days > 60) desc limit 20) t),
    'flow', jsonb_build_object(
        'posted', (select count(*) from posted),
        'relisted', (select count(*) from relisted where again),
        'by_family', (select coalesce(jsonb_agg(x order by (x ->> 'n')::int desc), '[]'::jsonb) from (
            select jsonb_build_object('key', role_family, 'n', count(*), 'relisted', count(*) filter (where again)) x
              from relisted where role_family is not null and role_family <> 'other'
             group by role_family having count(*) >= 30 order by count(*) desc limit 30) t)),
    'events', jsonb_build_object(
        'reopened', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'reopened' and e.at >= p_from and e.at < p_to),
        'date_changed', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'date_changed' and e.at >= p_from and e.at < p_to),
        'title_changed', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'changed' and e.detail ? 'title' and e.at >= p_from and e.at < p_to),
        'pay_added', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'changed' and e.detail #>> '{salary,from,min}' is null and e.detail #>> '{salary,from,max}' is null
                        and e.detail ? 'salary' and e.at >= p_from and e.at < p_to),
        'pay_changed', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'changed' and e.detail ? 'salary' and e.at >= p_from and e.at < p_to),
        'taken_down', (select count(*) from public.job_events e join ok on ok.id = e.company_id
                      join public.jobs ej on ej.id = e.job_id and (p_country is null or p_country = any(ej.countries))
                      where e.event = 'taken_down' and (e.reason is null or e.reason not like 'older_than_%')
                        and coalesce((e.detail ->> 'backfill')::boolean, false) = false
                        and e.at >= p_from and e.at < p_to))
  );
$$;

create or replace function public.insight_snapshot(p_rates jsonb, p_exclude uuid[] default '{}', p_country text default null)
returns table (scope_type text, scope_key text, metrics jsonb)
language sql stable security definer set search_path = public set statement_timeout = '120s' as $$
  with s0 as (
    select jb.company_id, jb.role_family, jb.seniority, jb.workplace, jb.countries, jb.posted_at, jb.title, c.industry,
           case
             when (jb.salary_min is not null or jb.salary_max is not null)
              and jb.salary_currency is not null
              and (p_rates ->> upper(jb.salary_currency)) is not null
              and ((coalesce(jb.salary_min, jb.salary_max) + coalesce(jb.salary_max, jb.salary_min)) / 2.0)
                  / (p_rates ->> upper(jb.salary_currency))::numeric between 10000 and 1000000
             then ((coalesce(jb.salary_min, jb.salary_max) + coalesce(jb.salary_max, jb.salary_min)) / 2.0)
                  / (p_rates ->> upper(jb.salary_currency))::numeric
           end as sal_raw, jb.id
      from public.jobs jb join public.companies c on c.id = jb.company_id
     where jb.status = 'active' and jb.in_region is distinct from false
       and (p_country is null or p_country = any(jb.countries))
       and c.status = 'active' and coalesce(c.industry, '') <> 'staffing' and not (c.id = any(p_exclude))
  ), s1 as (
    select s0.*, case when sal_raw is not null
                       and row_number() over (partition by company_id, lower(btrim(title)), round(sal_raw, -3) order by id) = 1
                      then sal_raw end as sal1
      from s0
  ), s as (
    select s1.*, case when sal1 is not null
                       and row_number() over (partition by company_id, role_family, (sal1 is not null) order by id) <= 3
                      then sal1 end as sal
      from s1
  ), scoped as (
    select 'all'::text as st, 'all'::text as sk, s.* from s
    union all select 'family', role_family, s.* from s where role_family is not null and role_family <> 'other'
    union all select 'country', country, s.* from s, unnest(s.countries) as country
    union all select 'industry', industry, s.* from s where industry is not null
    union all select 'seniority', seniority, s.* from s where seniority is not null
    union all select 'workplace', workplace, s.* from s where workplace <> 'unknown'
  )
  select st, sk, jsonb_build_object(
    'open_roles', count(*),
    'companies', count(distinct company_id),
    'dated', count(posted_at),
    'posted_24h', count(*) filter (where posted_at >= now() - interval '24 hours'),
    'posted_7d', count(*) filter (where posted_at >= now() - interval '7 days'),
    'remote', count(*) filter (where workplace = 'remote'),
    'salary_n', count(sal),
    'salary_listed', count(sal_raw),
    'salary_p50', round(percentile_cont(0.5) within group (order by sal)::numeric),
    'days_p50', round(percentile_cont(0.5) within group (order by extract(epoch from (now() - posted_at)) / 86400.0)::numeric, 1),
    'over30', count(*) filter (where posted_at < now() - interval '30 days'),
    'over60', count(*) filter (where posted_at < now() - interval '60 days')
  )
  from scoped
  group by st, sk
  having st = 'all' or count(*) >= 20;
$$;

revoke execute on function public.insight_stats(timestamptz, timestamptz, jsonb, uuid[], timestamptz, text) from anon, authenticated, public;
revoke execute on function public.insight_friction(timestamptz, timestamptz, uuid[], timestamptz, text) from anon, authenticated, public;
revoke execute on function public.insight_snapshot(jsonb, uuid[], text) from anon, authenticated, public;
grant execute on function public.insight_stats(timestamptz, timestamptz, jsonb, uuid[], timestamptz, text) to service_role;
grant execute on function public.insight_friction(timestamptz, timestamptz, uuid[], timestamptz, text) to service_role;
grant execute on function public.insight_snapshot(jsonb, uuid[], text) to service_role;
