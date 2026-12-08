-- Location pages were 500ing: every request ran `job_location_counts`, a three-way aggregation over `jobs`,
-- under the 8 s PostgREST timeout. After a deploy the ISR cache is cold, crawlers stampede, and none of the
-- runs finish so nothing is cached. Serve the counts from a small table instead; refresh it off the request path.

create table if not exists public.job_location_count_cache (
  role_family text not null,
  kind text not null,
  value text not null,
  n bigint not null,
  primary key (role_family, kind, value)
);
alter table public.job_location_count_cache enable row level security; -- service role only

create or replace function public.refresh_job_location_counts()
returns integer
language plpgsql
security definer
set search_path = public
set statement_timeout = '10min'
as $$
declare
  n integer := 0;
  c text;
begin
  for c in select distinct city from public.job_cities loop
    n := n + public.refresh_city_location_count(c);
  end loop;
  for c in select distinct value from public.job_location_count_cache where kind = 'country' loop
    n := n + public.refresh_country_location_count(c);
  end loop;
  n := n + public.refresh_remote_location_count();
  return n;
end;
$$;

-- Per-place refreshes: one indexed lookup each, so a busy `jobs` table cannot 8s-timeout the whole rebuild.
create or replace function public.refresh_city_location_count(p_city text)
returns integer
language plpgsql security definer set search_path = public set statement_timeout = '30s' as $$
declare n integer;
begin
  delete from public.job_location_count_cache where kind = 'city' and value = p_city;
  insert into public.job_location_count_cache (role_family, kind, value, n)
  select coalesce(j.role_family, 'other'), 'city', p_city, count(*)
    from public.job_cities jc
    join public.jobs j on j.id = jc.job_id
   where j.status = 'active' and jc.city = p_city
   group by 1;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.refresh_country_location_count(p_country text)
returns integer
language plpgsql security definer set search_path = public set statement_timeout = '30s' as $$
declare n integer;
begin
  delete from public.job_location_count_cache where kind = 'country' and value = p_country;
  insert into public.job_location_count_cache (role_family, kind, value, n)
  select coalesce(j.role_family, 'other'), 'country', p_country, count(*)
    from public.jobs j
   where j.status = 'active' and j.countries @> array[p_country]
   group by 1;
  get diagnostics n = row_count;
  return n;
end;
$$;

create or replace function public.refresh_remote_location_count()
returns integer
language plpgsql security definer set search_path = public set statement_timeout = '60s' as $$
declare n integer;
begin
  delete from public.job_location_count_cache where kind = 'remote';
  insert into public.job_location_count_cache (role_family, kind, value, n)
  select coalesce(j.role_family, 'other'), 'remote', 'remote', count(*)
    from public.jobs j
   where j.status = 'active' and j.workplace = 'remote'
   group by 1;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public.refresh_job_location_counts() from anon, authenticated, public;
revoke execute on function public.refresh_city_location_count(text) from anon, authenticated, public;
revoke execute on function public.refresh_country_location_count(text) from anon, authenticated, public;
revoke execute on function public.refresh_remote_location_count() from anon, authenticated, public;
grant execute on function public.refresh_job_location_counts() to service_role;
grant execute on function public.refresh_city_location_count(text) to service_role;
grant execute on function public.refresh_country_location_count(text) to service_role;
grant execute on function public.refresh_remote_location_count() to service_role;

create or replace function public.job_location_counts()
returns table (role_family text, kind text, value text, n bigint)
language sql stable security definer set search_path = public as $$
  select c.role_family, c.kind, c.value, c.n
    from public.job_location_count_cache c
   order by 1, 2, 3
$$;

-- Location page stats: one round trip with a 30 s timeout instead of paging `jobs` under the 8 s REST limit.
create or replace function public.location_stat_jobs(
  p_family text default null,
  p_city text default null,
  p_country text default null,
  p_remote boolean default false,
  p_limit integer default 5000
)
returns table (
  company_id uuid,
  skills text[],
  workplace text,
  posted_at timestamptz,
  first_seen_at timestamptz,
  seniority text,
  countries text[],
  salary_min integer,
  salary_max integer,
  salary_currency text
)
language sql stable security definer
set search_path = public
set statement_timeout = '30s'
as $$
  select j.company_id, j.skills, j.workplace, j.posted_at, j.first_seen_at, j.seniority, j.countries,
         j.salary_min, j.salary_max, j.salary_currency
    from public.jobs j
   where j.status = 'active'
     and (p_family is null or j.role_family = p_family)
     and (
       (p_city is not null and exists (select 1 from public.job_cities jc where jc.job_id = j.id and jc.city = p_city))
       or (p_country is not null and j.countries @> array[p_country])
       or (coalesce(p_remote, false) and j.workplace = 'remote')
       or (p_city is null and p_country is null and not coalesce(p_remote, false))
     )
   order by j.id
   limit least(coalesce(p_limit, 5000), 20000)
$$;

revoke execute on function public.location_stat_jobs(text, text, text, boolean, integer) from anon, authenticated, public;
grant execute on function public.location_stat_jobs(text, text, text, boolean, integer) to service_role;
