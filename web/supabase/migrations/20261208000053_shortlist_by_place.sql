-- On-site and hybrid jobs have to be near where someone lives when they said they would not move. The country filter
-- cannot tell Boston from Las Vegas, so the search used to take the nearest jobs in the whole country and the state rule
-- then threw most of them away, leaving too few. `jobs.places` holds the state or region a listing names (read by
-- `jobPlaces` in the app, e.g. 'US-MA', 'GB-LON'); empty means it names none we know, and such a job stays in, as in the app.
--
--   p_office_country   the country they live in; the rule applies only to jobs that list it
--   p_office_places    the places they can reach (their own plus any that share a job market); null turns the rule off
--
-- After applying: run scripts/backfill-job-places.mts --apply, then set JOB_PLACES=1 so new jobs are stamped and the
-- search passes the two arguments.
alter table public.jobs add column if not exists places text[];
create index if not exists jobs_active_places_idx on public.jobs using gin (places) where status = 'active';

drop function if exists public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz, text[], text[], text[], text[], text[], integer, text[]);

create or replace function public.shortlist_jobs(
  p_candidate_id uuid,
  p_limit integer default 50,
  p_regions text[] default null,
  p_workplaces text[] default null,
  p_seniorities text[] default null,
  p_exclude_company_ids uuid[] default null,
  p_since timestamptz default null,
  p_countries text[] default null,
  p_scope_regions text[] default null,
  p_languages text[] default null,
  p_role_families text[] default null,
  p_employment_types text[] default null,
  p_max_years integer default null,
  p_exclude_industries text[] default null,
  p_office_country text default null,
  p_office_places text[] default null
)
returns table (job_id uuid, similarity double precision)
language plpgsql stable security definer
set search_path = public, extensions
as $$
declare
  v extensions.vector(768);
  ids uuid[];
  sims double precision[];
begin
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  perform set_config('hnsw.max_scan_tuples', '4000', true);

  select c.embedding into v from public.candidates c where c.id = p_candidate_id;
  if v is null then
    return;
  end if;

  perform set_config('enable_sort', 'off', true);

  select coalesce(array_agg(n.id), '{}'), coalesce(array_agg(n.sim), '{}')
  into ids, sims
  from (
    select j.id, 1 - (j.embedding <=> v) as sim
    from public.jobs j
    where j.status = 'active'
      and j.in_region
      and j.embedding is not null
      and (p_regions is null or j.regions && p_regions or j.remote_scope = 'global')
      and (p_workplaces is null or j.workplace = any(p_workplaces) or j.workplace = 'unknown')
      and (p_seniorities is null or j.seniority is null or j.seniority = any(p_seniorities))
      and (p_role_families is null or j.role_family is null or j.role_family = 'other' or j.role_family = any(p_role_families))
      and (
        p_employment_types is null
        or j.employment_type is null
        or j.employment_type = any(p_employment_types)
        or (j.employment_type = 'temporary' and p_employment_types && array['contract']::text[])
      )
      and (
        p_max_years is null
        or not exists (
          select 1 from public.job_facts jf
          where jf.job_id = j.id and jf.years_min is not null and jf.years_min > p_max_years
        )
      )
      and (p_exclude_company_ids is null or not (j.company_id = any(p_exclude_company_ids)))
      and (
        p_exclude_industries is null
        or not exists (
          select 1 from public.companies co
          where co.id = j.company_id and co.industry = any(p_exclude_industries)
        )
      )
      and (
        p_office_places is null
        or p_office_country is null
        or coalesce(j.workplace, 'unknown') not in ('onsite', 'hybrid')
        or not (p_office_country = any(j.countries))
        or j.places is null
        or cardinality(j.places) = 0
        or j.places && p_office_places
      )
      and (p_since is null or j.first_seen_at >= p_since)
      and (
        p_countries is null
        or cardinality(p_countries) = 0
        or j.countries && p_countries
        or (
          coalesce(j.workplace, 'unknown') = 'remote'
          and (j.remote_scope is null or j.remote_scope = 'global' or j.remote_scope = any(coalesce(p_scope_regions, '{}')))
        )
      )
      and (
        p_languages is null
        or not exists (
          select 1 from public.job_facts jf
          where jf.job_id = j.id and cardinality(jf.languages) > 0 and not (jf.languages <@ p_languages)
        )
      )
      and not exists (select 1 from public.matches m where m.candidate_id = p_candidate_id and m.job_id = j.id)
    order by j.embedding <=> v
    limit p_limit
  ) n;

  perform set_config('enable_sort', 'on', true);

  if cardinality(ids) >= p_limit then
    return query select t.id, t.sim from unnest(ids, sims) as t(id, sim) order by t.sim desc;
    return;
  end if;

  return query
  with f as materialized (
    select j.id, j.embedding
    from public.jobs j
    where j.status = 'active'
      and j.in_region
      and j.embedding is not null
      and (p_regions is null or j.regions && p_regions or j.remote_scope = 'global')
      and (p_workplaces is null or j.workplace = any(p_workplaces) or j.workplace = 'unknown')
      and (p_seniorities is null or j.seniority is null or j.seniority = any(p_seniorities))
      and (p_role_families is null or j.role_family is null or j.role_family = 'other' or j.role_family = any(p_role_families))
      and (
        p_employment_types is null
        or j.employment_type is null
        or j.employment_type = any(p_employment_types)
        or (j.employment_type = 'temporary' and p_employment_types && array['contract']::text[])
      )
      and (
        p_max_years is null
        or not exists (
          select 1 from public.job_facts jf
          where jf.job_id = j.id and jf.years_min is not null and jf.years_min > p_max_years
        )
      )
      and (p_exclude_company_ids is null or not (j.company_id = any(p_exclude_company_ids)))
      and (
        p_exclude_industries is null
        or not exists (
          select 1 from public.companies co
          where co.id = j.company_id and co.industry = any(p_exclude_industries)
        )
      )
      and (
        p_office_places is null
        or p_office_country is null
        or coalesce(j.workplace, 'unknown') not in ('onsite', 'hybrid')
        or not (p_office_country = any(j.countries))
        or j.places is null
        or cardinality(j.places) = 0
        or j.places && p_office_places
      )
      and (p_since is null or j.first_seen_at >= p_since)
      and (
        p_countries is null
        or cardinality(p_countries) = 0
        or j.countries && p_countries
        or (
          coalesce(j.workplace, 'unknown') = 'remote'
          and (j.remote_scope is null or j.remote_scope = 'global' or j.remote_scope = any(coalesce(p_scope_regions, '{}')))
        )
      )
      and (
        p_languages is null
        or not exists (
          select 1 from public.job_facts jf
          where jf.job_id = j.id and cardinality(jf.languages) > 0 and not (jf.languages <@ p_languages)
        )
      )
      and not exists (select 1 from public.matches m where m.candidate_id = p_candidate_id and m.job_id = j.id)
  )
  select f.id, 1 - (f.embedding <=> v) as sim
  from f
  order by sim desc
  limit p_limit;
end;
$$;

revoke execute on function public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz, text[], text[], text[], text[], text[], integer, text[], text, text[]) from anon, authenticated, public;
