-- shortlist_jobs joined the candidate row to jobs and ordered by distance to the joined column. Postgres can't use
-- the HNSW index for that, so it read every embedded job (30k+ vectors) and sorted them, which blew the API
-- statement timeout. Onboarding then finished without ever producing matches.
--
-- Fetching the candidate vector into a variable first makes it a plain parameter, which the index can order by.
-- Iterative scan keeps walking the index until enough rows survive the filters, so strict filters still fill the
-- shortlist. Same signature and results as before; measured ~7ms warm against a >9s timeout.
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
begin
  -- Transaction-local, so nothing leaks to other queries on the connection.
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);
  perform set_config('hnsw.ef_search', '100', true);

  select c.embedding into v from public.candidates c where c.id = p_candidate_id;
  if v is null then
    return;
  end if;

  return query
  select n.id, n.sim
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
  ) n
  -- Relaxed-order scans can return neighbours slightly out of order.
  order by n.sim desc;
end;
$$;

revoke execute on function public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz) from anon, authenticated, public;
