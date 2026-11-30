-- Location pages ("software engineer jobs in New York"). `jobs.locations` was never populated and `location_raw`
-- is free text, so each job gets rows in `job_cities` naming the canonical cities it is in (see
-- src/lib/locations/cities.ts). Enrichment fills it for new jobs; `npm run ops -- cities` backfills the rest.
--
-- It is a side table rather than a column on `jobs` on purpose: `jobs` carries an HNSW vector index, so updating
-- an indexed column re-inserts the row into that graph (about 5 rows/s), which makes a backfill take hours.
create table if not exists public.job_cities (
  job_id uuid not null references public.jobs (id) on delete cascade,
  city text not null,
  primary key (job_id, city)
);
create index if not exists job_cities_city_idx on public.job_cities (city);
alter table public.job_cities enable row level security; -- service role only, like the other engine tables

-- Country pages filter active jobs by country code.
create index if not exists jobs_active_countries_idx on public.jobs using gin (countries) where status = 'active';

-- Open-role counts for every role family in every city, country and for remote, in one query. The site uses
-- it to decide which location pages have enough data to exist, and to build the sitemap.
create or replace function public.job_location_counts()
returns table (role_family text, kind text, value text, n bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(j.role_family, 'other'), 'city'::text, jc.city, count(*)
    from public.job_cities jc join public.jobs j on j.id = jc.job_id where j.status = 'active' group by 1, 3
  union all
  select coalesce(j.role_family, 'other'), 'country'::text, c, count(*)
    from public.jobs j, unnest(j.countries) c where j.status = 'active' group by 1, 3
  union all
  select coalesce(j.role_family, 'other'), 'remote'::text, 'remote'::text, count(*)
    from public.jobs j where j.status = 'active' and j.workplace = 'remote' group by 1
  order by 1, 2, 3
$$;

revoke execute on function public.job_location_counts() from anon, authenticated, public;
grant execute on function public.job_location_counts() to service_role;
