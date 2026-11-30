-- The vector index only helps when most jobs pass the filters. With selective preferences (say on-site only at
-- manager level or above) the iterative index scan walks tens of thousands of vectors to find a handful of
-- survivors and hits the API statement timeout, so onboarding finished without ever producing matches.
--
-- Two paths now: try the index with a capped scan (forced, because the planner misjudges these filters), and if that doesn't fill the shortlist the filters must be
-- selective, so filter first and compute distances on only the survivors (a materialized CTE can't use the index).
-- Same signature and shape as before.
create or replace function public.shortlist_jobs(
  p_candidate_id uuid,
  p_limit integer default 50,
  p_regions text[] default null,
  p_workplaces text[] default null,
  p_seniorities text[] default null,
  p_exclude_company_ids uuid[] default null,
  p_since timestamptz default null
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
      and not exists (select 1 from public.matches m where m.candidate_id = p_candidate_id and m.job_id = j.id)
  )
  select f.id, 1 - (f.embedding <=> v) as sim
  from f
  order by sim desc
  limit p_limit;
end;
$$;

revoke execute on function public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz) from anon, authenticated, public;
