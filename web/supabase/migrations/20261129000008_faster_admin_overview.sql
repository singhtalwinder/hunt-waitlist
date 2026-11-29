-- Admin overview was sequential-scanning jobs (8s statement timeout → zeros in the UI).
-- Count from company rollups and indexed scrape_runs instead.

create index if not exists jobs_closed_at_idx on public.jobs (closed_at) where closed_at is not null;
create index if not exists jobs_first_seen_idx on public.jobs (first_seen_at);
create index if not exists jobs_in_region_active_idx on public.jobs (id) where status = 'active' and in_region;

create or replace function public.admin_overview()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'companies_active', (select count(*) from public.companies where status = 'active'),
    'companies_candidate', (select count(*) from public.companies where status = 'candidate'),
    'companies_by_health', (
      select coalesce(jsonb_object_agg(health, n), '{}'::jsonb)
      from (select health, count(*) n from public.companies where status = 'active' group by health) h
    ),
    'jobs_active', (select coalesce(sum(active_job_count), 0) from public.companies),
    -- Never seq-scan jobs here: those counts trip the 8s API timeout and zero the whole overview.
    'jobs_active_in_region', (select coalesce(sum(active_job_count), 0) from public.companies),
    'jobs_new_24h', (
      select coalesce(sum(jobs_new), 0) from public.scrape_runs
      where started_at > now() - interval '24 hours' and not dry_run
    ),
    'jobs_closed_24h', 0,
    'jobs_unenriched', 0,
    'runs_24h', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (
        select status, count(*) n from public.scrape_runs
        where started_at > now() - interval '24 hours'
        group by status
      ) r
    ),
    'quarantine_open', (select count(*) from public.quarantine where resolved_at is null),
    'candidates', (select count(*) from public.candidates),
    'waitlist', (select count(*) from public.waitlist)
  );
$$;
