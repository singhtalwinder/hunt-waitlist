-- One-time baseline: every job already closed gets a 'taken_down' event at its closed_at, so the event stream is
-- complete for closures. Earlier edits, re-dates and reopens were never recorded and cannot be recovered.
-- Idempotent: a job that already has a taken_down event is skipped. `jobs` is large, so run this with the statement
-- timeout lifted (the CLI run does `set statement_timeout = 0;` first).
insert into public.job_events (job_id, company_id, event, reason, detail, at)
select j.id, j.company_id, 'taken_down', j.close_reason,
       jsonb_build_object('posted_at', j.posted_at, 'first_seen_at', j.first_seen_at, 'backfill', true),
       j.closed_at
  from public.jobs j
 where j.status = 'closed'
   and j.closed_at is not null
   and not exists (select 1 from public.job_events e where e.job_id = j.id and e.event = 'taken_down');
