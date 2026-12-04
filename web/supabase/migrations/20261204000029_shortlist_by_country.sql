-- The shortlist only knew four regions, and everything outside the US, UK and Europe is one of them ('other').
-- A candidate who wants Singapore was shortlisted against every job in India, Japan, Brazil, Canada and the Gulf, and
-- the country check ran afterwards on the 80 that won. In a market that is a small share of the index most of those
-- slots were jobs they would never see.
--
-- The country filter now runs inside the shortlist, with the same rules as `inWantedCountries` in match/score.ts
-- (which still has the final say): a job passes when it names no country, names a wanted one, or is a remote role
-- open to the whole world or to a region that holds a wanted country. It works the same for every country, so no
-- market needs special handling.
--
-- p_countries   the countries the candidate wants to work in; null or empty means anywhere.
-- p_scope_regions   the regions ('us', 'uk', 'eu') those countries belong to, for "Remote - US" style jobs. 'other'
--                   is left out on purpose: a remote role scoped to "the rest of the world" is only a match when it
--                   names one of the wanted countries (or none at all).
--
-- p_languages      canonical lowercase names of the languages the candidate speaks (English always included). A job
--                   whose posting requires a language outside this list is left out; a job nobody has read yet, or
--                   one that requires none, passes. null means no language filter.
--
-- All three new arguments default to null, so the previous seven-argument call keeps working while code is deployed.
drop function if exists public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz);
drop function if exists public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz, text[], text[]);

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
  p_languages text[] default null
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
  -- Transaction-local, so nothing leaks to other queries on the connection.
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);
  perform set_config('hnsw.max_scan_tuples', '4000', true);

  select c.embedding into v from public.candidates c where c.id = p_candidate_id;
  if v is null then
    return;
  end if;

  -- The planner underestimates how many jobs pass these filters and picks a full sort over the index. With sorting
  -- disabled, ordering by distance can only be done by the index.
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
      and (p_exclude_company_ids is null or not (j.company_id = any(p_exclude_company_ids)))
      and (p_since is null or j.first_seen_at >= p_since)
      and (
        p_countries is null
        or cardinality(p_countries) = 0
        or cardinality(j.countries) = 0
        or j.countries && p_countries
        or (
          coalesce(j.workplace, 'unknown') not in ('onsite', 'hybrid')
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
    -- Relaxed-order scans can return neighbours slightly out of order.
    return query select t.id, t.sim from unnest(ids, sims) as t(id, sim) order by t.sim desc;
    return;
  end if;

  -- Selective filters: the index scan gave up before finding enough, so filter first and rank the survivors.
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
      and (p_exclude_company_ids is null or not (j.company_id = any(p_exclude_company_ids)))
      and (p_since is null or j.first_seen_at >= p_since)
      and (
        p_countries is null
        or cardinality(p_countries) = 0
        or cardinality(j.countries) = 0
        or j.countries && p_countries
        or (
          coalesce(j.workplace, 'unknown') not in ('onsite', 'hybrid')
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

revoke execute on function public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz, text[], text[], text[]) from anon, authenticated, public;

-- Required languages are compared as canonical lowercase names (see src/lib/languages.ts). Rows written before that
-- keep their old spelling, so bring them in line once.
update public.job_facts
set languages = coalesce(
  (select array_agg(distinct case lower(trim(l)) when 'chinese' then 'mandarin' when 'filipino' then 'tagalog' else lower(trim(l)) end)
   from unnest(languages) l where trim(l) <> ''),
  '{}'
)
where cardinality(languages) > 0;
