-- Three things that make country-level problems visible and fixable, none of them specific to one country.
--
-- 1. companies.country: where a company belongs (ISO code), so the pipeline can be read per country: found, waiting to
--    be evaluated, rejected, active. Set by the source that found it (Wikidata names the country), else from the
--    country of its open roles, else from the country code of its domain. country_source says which.
-- 2. market_health(): one row per country with who wants it, how many jobs and employers it has, and where the
--    candidates for it are in the pipeline. It feeds the admin page and the evaluation queue's priority.
-- 3. jobs_needing_facts(): the next postings nobody has read yet, for the job-facts task (languages, time zone,
--    visa stance) that matching now uses.

alter table public.companies
  add column if not exists country text,
  add column if not exists country_source text;

alter table public.companies drop constraint if exists companies_country_check;
alter table public.companies add constraint companies_country_check check (
  (country is null or country ~ '^[A-Z]{2}$') and (country_source is null or country_source in ('source', 'jobs', 'tld', 'manual'))
);

create index if not exists companies_country_idx on public.companies (country) where country is not null;

-- Takes the country from where a company's open roles are (the one most of them name), unless a source stated it or an
-- admin set it. Roles in the same company are rarely in more than a few countries, so the most common one is the base.
create or replace function public.refresh_company_countries()
returns integer
language plpgsql security definer set search_path = public as $$
declare
  changed integer;
begin
  with counted as (
    select j.company_id, cc as country, count(*) as n
    from public.jobs j, unnest(j.countries) cc
    where j.status = 'active' and j.company_id is not null
    group by j.company_id, cc
  ), best as (
    select distinct on (company_id) company_id, country
    from counted
    order by company_id, n desc, country
  )
  update public.companies c
     set country = b.country, country_source = 'jobs'
    from best b
   where c.id = b.company_id
     and coalesce(c.country_source, '') not in ('source', 'manual')
     and c.country is distinct from b.country;
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke execute on function public.refresh_company_countries() from anon, authenticated, public;
grant execute on function public.refresh_company_countries() to service_role;

-- One row per country. `demand` is onboarded candidates who picked the country to work in. `jobs`/`job_companies` are
-- what is live there now. The pipeline columns count companies by `companies.country`, so a country whose candidates
-- never turn into active employers shows where they stop: still waiting to be evaluated, rejected for lack of a job
-- source, or waiting for a human.
create or replace function public.market_health()
returns table (
  country text,
  demand integer,
  jobs integer,
  jobs_7d integer,
  job_companies integer,
  pipeline integer,
  unevaluated integer,
  needs_review integer,
  rejected_no_source integer,
  rejected_other integer,
  active integer
)
language sql stable security definer set search_path = public as $$
  with demand as (
    select upper(w) as country, count(*)::integer as n
    from public.candidates c, jsonb_array_elements_text(
      case when jsonb_typeof(c.preferences -> 'workCountries') = 'array' then c.preferences -> 'workCountries' else '[]'::jsonb end
    ) w
    where c.onboarding_completed_at is not null
    group by 1
  ), live as (
    select cc as country,
           count(*)::integer as jobs,
           (count(*) filter (where j.first_seen_at > now() - interval '7 days'))::integer as jobs_7d,
           count(distinct j.company_id)::integer as companies
    from public.jobs j, unnest(j.countries) cc
    where j.status = 'active' and j.in_region
    group by cc
  ), pipe as (
    select c.country,
           count(*)::integer as total,
           (count(*) filter (where c.status = 'candidate' and c.evaluated_at is null))::integer as unevaluated,
           (count(*) filter (where c.status = 'candidate' and c.evaluated_at is not null))::integer as needs_review,
           (count(*) filter (where c.status = 'rejected' and (c.review_reason ilike '%no job source%' or c.review_reason ilike '%no scrape source%')))::integer as rejected_no_source,
           (count(*) filter (where c.status = 'rejected' and not coalesce(c.review_reason ilike '%no job source%' or c.review_reason ilike '%no scrape source%', false)))::integer as rejected_other,
           (count(*) filter (where c.status = 'active'))::integer as active
    from public.companies c
    where c.country is not null
    group by c.country
  )
  select coalesce(d.country, l.country, p.country) as country,
         coalesce(d.n, 0), coalesce(l.jobs, 0), coalesce(l.jobs_7d, 0), coalesce(l.companies, 0),
         coalesce(p.total, 0), coalesce(p.unevaluated, 0), coalesce(p.needs_review, 0),
         coalesce(p.rejected_no_source, 0), coalesce(p.rejected_other, 0), coalesce(p.active, 0)
  from demand d
  full join live l on l.country = d.country
  full join pipe p on p.country = coalesce(d.country, l.country)
  where coalesce(d.country, l.country, p.country) is not null;
$$;

revoke execute on function public.market_health() from anon, authenticated, public;
grant execute on function public.market_health() to service_role;

-- Postings nobody has read yet, newest first. Only live postings in a market we serve, with enough text to read.
create or replace function public.jobs_needing_facts(p_limit integer default 200)
returns table (id uuid, title text, description text, location_raw text, department text, company_name text)
language sql stable security definer set search_path = public as $$
  select j.id, j.title, j.description, j.location_raw, j.department, c.name
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.status = 'active'
    and j.in_region
    and j.description is not null
    and length(j.description) >= 300
    and not exists (select 1 from public.job_facts f where f.job_id = j.id)
  order by j.first_seen_at desc
  limit greatest(p_limit, 0);
$$;

revoke execute on function public.jobs_needing_facts(integer) from anon, authenticated, public;
grant execute on function public.jobs_needing_facts(integer) to service_role;
