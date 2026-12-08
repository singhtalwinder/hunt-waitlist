-- Longer statement timeouts for the few engine statements that legitimately need them.
--
-- Every REST call runs under the `authenticator` role's 8 s statement_timeout, and this instance is disk-bound: rewriting
-- one `jobs` row costs about 100 ms (every update of a row that has a vector also inserts into the HNSW index), and finding
-- the titles still waiting for a profile reads about 40,000 table pages. So three statements could never finish:
--
--   * titles_needing_profile:  scans the active "other" postings (about 4.7 s warm, over 8 s cold). `label-titles-now`
--                               failed every run with 57014.
--   * close_jobs:               closing a batch of postings (about 0.1 s each).
--   * touch_verified (new):     marks postings as checked. A plain `update ... in (ids)` of 100 rows took 9 s; `verify-delist`
--                               sent 500 at a time and failed every hour, three attempts each.
--
-- A `set statement_timeout` on the function is honoured through PostgREST (checked: a 12 s function ran under it, the same
-- function without it died at 8.7 s), so the limit is raised only here, not for the role.

alter function public.titles_needing_profile(integer, text[], text[]) set statement_timeout = '60s';
alter function public.close_jobs(uuid[], text) set statement_timeout = '120s';

create or replace function public.touch_verified(p_ids uuid[])
returns integer
language sql security definer set search_path = public set statement_timeout = '120s' as $$
  with updated as (
    update public.jobs
       set verified_at = now()
     where id = any(p_ids)
    returning 1
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.touch_verified(uuid[]) from anon, authenticated, public;
grant execute on function public.touch_verified(uuid[]) to service_role;
