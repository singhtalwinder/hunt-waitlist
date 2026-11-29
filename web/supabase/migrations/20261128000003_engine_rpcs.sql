-- Bulk job state transitions used by the scraper, so a run never issues one UPDATE per job.

-- Jobs seen in a complete or partial run: refresh, reset strikes, and reopen anything that came back.
create or replace function public.mark_jobs_seen(p_ids uuid[])
returns integer
language sql security definer set search_path = public as $$
  with updated as (
    update public.jobs
       set last_seen_at = now(),
           missing_count = 0,
           status = 'active',
           closed_at = null,
           close_reason = null
     where id = any(p_ids)
    returning 1
  )
  select count(*)::integer from updated;
$$;

-- Jobs absent from a complete run: add a strike; two strikes queue the job for verify-delist.
create or replace function public.mark_jobs_missing(p_ids uuid[])
returns table (job_id uuid, missing_count integer, status text)
language sql security definer set search_path = public as $$
  update public.jobs j
     set missing_count = j.missing_count + 1,
         status = case when j.missing_count + 1 >= 2 then 'pending_delist' else j.status end
   where j.id = any(p_ids)
     and j.status <> 'closed'
  returning j.id, j.missing_count, j.status;
$$;

-- Closes jobs that verify-delist confirmed are gone.
create or replace function public.close_jobs(p_ids uuid[], p_reason text)
returns integer
language sql security definer set search_path = public as $$
  with updated as (
    update public.jobs
       set status = 'closed', closed_at = now(), close_reason = p_reason
     where id = any(p_ids) and status <> 'closed'
    returning 1
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.mark_jobs_seen(uuid[]) from anon, authenticated, public;
revoke execute on function public.mark_jobs_missing(uuid[]) from anon, authenticated, public;
revoke execute on function public.close_jobs(uuid[], text) from anon, authenticated, public;
