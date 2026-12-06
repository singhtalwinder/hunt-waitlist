-- History that the scrape used to overwrite or discard, kept in side tables so `jobs` (and its HNSW index) is untouched.
--
--   job_events    append-only: a job taken down, reopened, re-dated by the employer, or changed (title, pay, ...).
--   long_listed   postings dated more than the age cap ago. The engine does not store them in `jobs`; this keeps a light
--                 row so "still listed after 90 days" can be measured without touching matching or embeddings.
--   job_lineage   links a role that was re-listed under a new URL or id (same company, title and location).
--
-- "Taken down" only ever means "no longer on the careers page"; nobody reports hires to Hunt. A close_reason that starts
-- with 'older_than_' is Hunt's own age rule (the cap has been 28, 90 and 56 days at different times), not the employer.

create table if not exists public.job_events (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.jobs (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  event text not null check (event in ('taken_down', 'reopened', 'date_changed', 'changed')),
  -- taken_down: the close reason.
  reason text,
  detail jsonb not null default '{}'::jsonb,
  at timestamptz not null default now()
);

create index if not exists job_events_job_idx on public.job_events (job_id, at);
create index if not exists job_events_company_idx on public.job_events (company_id, at);
create index if not exists job_events_event_idx on public.job_events (event, at);
alter table public.job_events enable row level security; -- service role only, like the other engine tables

create table if not exists public.long_listed (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- Same key the engine uses to match a posting to a stored job: 'id:<external id>' or 'url:<normalised url>'.
  job_key text not null,
  url text not null,
  title text not null,
  location_raw text,
  countries text[] not null default '{}',
  workplace text not null default 'unknown',
  -- From the title rules only; no model call.
  role_family text,
  lineage_key text,
  posted_at timestamptz not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- Two misses in a complete run of an authoritative source set `ended_at`, like the strikes on `jobs`.
  missing_count integer not null default 0,
  ended_at timestamptz,
  unique (company_id, job_key)
);

create index if not exists long_listed_lineage_idx on public.long_listed (lineage_key) where lineage_key is not null;
create index if not exists long_listed_posted_idx on public.long_listed (posted_at);
alter table public.long_listed enable row level security;

create table if not exists public.job_lineage (
  job_id uuid primary key references public.jobs (id) on delete cascade,
  lineage_key text not null
);

create index if not exists job_lineage_key_idx on public.job_lineage (lineage_key);
alter table public.job_lineage enable row level security;

-- Closing a job now records why and when in the same statement, so a close can never go unlogged and a job that was
-- already closed is never logged twice. Both verify-delist and the age rule close through this function.
create or replace function public.close_jobs(p_ids uuid[], p_reason text)
returns integer
language sql security definer set search_path = public as $$
  with updated as (
    update public.jobs
       set status = 'closed', closed_at = now(), close_reason = p_reason
     where id = any(p_ids) and status <> 'closed'
    returning id, company_id, posted_at, first_seen_at
  ), logged as (
    insert into public.job_events (job_id, company_id, event, reason, detail)
    select id, company_id, 'taken_down', p_reason,
           jsonb_build_object('posted_at', posted_at, 'first_seen_at', first_seen_at)
      from updated
    returning 1
  )
  select count(*)::integer from updated;
$$;

-- Bulk helpers for long_listed, so a scrape never issues one statement per posting.
create or replace function public.touch_long_listed(p_ids uuid[])
returns integer
language sql security definer set search_path = public as $$
  with updated as (
    update public.long_listed
       set last_seen_at = now(), missing_count = 0, ended_at = null
     where id = any(p_ids)
    returning 1
  )
  select count(*)::integer from updated;
$$;

create or replace function public.strike_long_listed(p_ids uuid[])
returns integer
language sql security definer set search_path = public as $$
  with updated as (
    update public.long_listed
       set missing_count = missing_count + 1,
           ended_at = case when missing_count + 1 >= 2 then now() else ended_at end
     where id = any(p_ids) and ended_at is null
    returning 1
  )
  select count(*)::integer from updated;
$$;

revoke execute on function public.touch_long_listed(uuid[]) from anon, authenticated, public;
revoke execute on function public.strike_long_listed(uuid[]) from anon, authenticated, public;
