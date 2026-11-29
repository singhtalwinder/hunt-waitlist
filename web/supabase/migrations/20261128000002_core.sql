-- Core Hunt schema: companies, scrape engine, jobs, candidates, matches, billing.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------------------
-- Companies and their scrape recipe
-- ---------------------------------------------------------------------------

create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text not null unique,
  website text,
  careers_url text,
  logo_url text,
  region text not null default 'unknown' check (region in ('us', 'uk', 'eu', 'other', 'unknown')),
  status text not null default 'candidate' check (status in ('candidate', 'active', 'paused', 'rejected')),
  health text not null default 'healthy' check (health in ('healthy', 'degraded', 'broken', 'paused')),
  consecutive_failures integer not null default 0,
  last_scraped_at timestamptz,
  last_success_at timestamptz,
  next_scrape_at timestamptz not null default now(),
  scrape_interval_hours integer not null default 24 check (scrape_interval_hours between 1 and 168),
  active_job_count integer not null default 0,
  last_good_job_count integer,
  last_content_hash text,
  discovered_from text not null default 'seed' check (discovered_from in ('seed', 'yc', 'outbound_link', 'ats_probe', 'manual')),
  discovered_via_company_id uuid references public.companies(id) on delete set null,
  review_reason text,
  is_tech boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index companies_due_idx on public.companies (next_scrape_at) where status = 'active';
create index companies_status_health_idx on public.companies (status, health);

create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

create table public.company_sources (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references public.companies(id) on delete cascade,
  method text not null check (method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )),
  ats_slug text,
  url text,
  config jsonb not null default '{}'::jsonb,
  confidence real not null default 0.5 check (confidence between 0 and 1),
  detected_at timestamptz not null default now(),
  last_success_at timestamptz,
  failures integer not null default 0,
  updated_at timestamptz not null default now()
);

create trigger company_sources_updated_at before update on public.company_sources
  for each row execute function public.set_updated_at();

create table public.company_links (
  from_company_id uuid not null references public.companies(id) on delete cascade,
  to_domain text not null,
  to_company_id uuid references public.companies(id) on delete set null,
  source_url text,
  first_seen_at timestamptz not null default now(),
  primary key (from_company_id, to_domain)
);

create index company_links_to_domain_idx on public.company_links (to_domain);

-- ---------------------------------------------------------------------------
-- Scrape runs, quarantine
-- ---------------------------------------------------------------------------

create table public.scrape_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  batch_id text,
  trigger_run_id text,
  method text,
  status text not null check (status in ('success', 'unchanged', 'suspect_empty', 'sanity_drop', 'error', 'dry_run')),
  error_class text check (error_class in (
    'network', 'http_4xx', 'http_5xx', 'blocked', 'parse_empty', 'schema_invalid', 'sanity_drop', 'config', 'unknown'
  )),
  error text,
  jobs_found integer not null default 0,
  jobs_new integer not null default 0,
  jobs_updated integer not null default 0,
  jobs_missing integer not null default 0,
  jobs_closed integer not null default 0,
  quarantined integer not null default 0,
  content_hash text,
  snapshot_path text,
  duration_ms integer,
  dry_run boolean not null default false,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index scrape_runs_company_idx on public.scrape_runs (company_id, started_at desc);
create index scrape_runs_started_idx on public.scrape_runs (started_at desc);

create table public.quarantine (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  scrape_run_id uuid references public.scrape_runs(id) on delete set null,
  payload jsonb not null,
  reason text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index quarantine_open_idx on public.quarantine (created_at desc) where resolved_at is null;

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  external_id text,
  url text not null unique,
  apply_url text,
  title text not null,
  description text,
  content_hash text,
  department text,
  location_raw text,
  locations text[] not null default '{}',
  countries text[] not null default '{}',
  regions text[] not null default '{}',
  workplace text not null default 'unknown' check (workplace in ('remote', 'hybrid', 'onsite', 'unknown')),
  remote_scope text check (remote_scope in ('us', 'uk', 'eu', 'global', 'other')),
  employment_type text check (employment_type in ('full_time', 'part_time', 'contract', 'internship', 'temporary')),
  seniority text check (seniority in ('intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'manager', 'director', 'executive')),
  role_family text,
  skills text[] not null default '{}',
  salary_min integer,
  salary_max integer,
  salary_currency text,
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  missing_count integer not null default 0,
  status text not null default 'active' check (status in ('active', 'pending_delist', 'closed')),
  closed_at timestamptz,
  close_reason text,
  in_region boolean,
  enriched_at timestamptz,
  enrich_error text,
  embedding extensions.vector(768),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index jobs_company_status_idx on public.jobs (company_id, status);
create index jobs_needs_enrich_idx on public.jobs (first_seen_at) where enriched_at is null and status <> 'closed';
create index jobs_matchable_idx on public.jobs (first_seen_at desc) where status = 'active' and in_region;
create index jobs_embedding_idx on public.jobs using hnsw (embedding extensions.vector_cosine_ops);

create trigger jobs_updated_at before update on public.jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Candidates and matches
-- ---------------------------------------------------------------------------

create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  full_name text,
  resume_path text,
  resume_text text,
  parse_status text not null default 'none' check (parse_status in ('none', 'pending', 'parsed', 'failed')),
  parse_error text,
  parsed_profile jsonb,
  preferences jsonb not null default '{}'::jsonb,
  embedding extensions.vector(768),
  onboarding_completed_at timestamptz,
  email_frequency text not null default 'weekly' check (email_frequency in ('weekly', 'off')),
  last_matched_at timestamptz,
  last_digest_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger candidates_updated_at before update on public.candidates
  for each row execute function public.set_updated_at();

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  job_id uuid not null references public.jobs(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  verdict text not null check (verdict in ('strong', 'stretch', 'skip')),
  explanation jsonb not null default '{}'::jsonb,
  state text not null default 'new' check (state in ('new', 'saved', 'dismissed', 'applied')),
  model text,
  shown_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (candidate_id, job_id)
);

create index matches_candidate_idx on public.matches (candidate_id, score desc);

create trigger matches_updated_at before update on public.matches
  for each row execute function public.set_updated_at();

create table public.digests (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  match_ids uuid[] not null default '{}',
  email_id text,
  status text not null default 'sent' check (status in ('sent', 'empty', 'failed')),
  error text,
  sent_at timestamptz not null default now()
);

create index digests_candidate_idx on public.digests (candidate_id, sent_at desc);

-- ---------------------------------------------------------------------------
-- Billing and ops
-- ---------------------------------------------------------------------------

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  status text,
  price_id text,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

create table public.alert_log (
  key text primary key,
  last_sent_at timestamptz not null default now(),
  count integer not null default 1
);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.companies enable row level security;
alter table public.company_sources enable row level security;
alter table public.company_links enable row level security;
alter table public.scrape_runs enable row level security;
alter table public.quarantine enable row level security;
alter table public.jobs enable row level security;
alter table public.candidates enable row level security;
alter table public.matches enable row level security;
alter table public.digests enable row level security;
alter table public.subscriptions enable row level security;
alter table public.alert_log enable row level security;

-- Engine tables are service-role only: revoke everything from client roles.
revoke all on public.company_sources, public.company_links, public.scrape_runs, public.quarantine,
  public.digests, public.alert_log from anon, authenticated;

-- Profiles: read own, update own name only.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
create policy "profiles read own" on public.profiles for select to authenticated using (id = auth.uid());
create policy "profiles update own" on public.profiles for update to authenticated using (id = auth.uid());

-- Companies and jobs: signed-in users can read public listing data.
revoke all on public.companies, public.jobs from anon, authenticated;
grant select (id, name, domain, website, careers_url, logo_url, region) on public.companies to authenticated;
grant select (
  id, company_id, url, apply_url, title, description, department, location_raw, locations, countries,
  regions, workplace, remote_scope, employment_type, seniority, role_family, skills, salary_min,
  salary_max, salary_currency, posted_at, first_seen_at, status
) on public.jobs to authenticated;
create policy "companies readable" on public.companies for select to authenticated using (status = 'active');
create policy "jobs readable" on public.jobs for select to authenticated using (true);

-- Candidates: own row; engine-owned columns are not writable by the user.
revoke all on public.candidates from anon, authenticated;
grant select (
  id, user_id, full_name, resume_path, parse_status, parse_error, parsed_profile, preferences,
  onboarding_completed_at, email_frequency, last_matched_at, created_at
) on public.candidates to authenticated;
grant insert (user_id, full_name, resume_path, preferences) on public.candidates to authenticated;
grant update (full_name, resume_path, parsed_profile, preferences, onboarding_completed_at, email_frequency)
  on public.candidates to authenticated;
create policy "candidates read own" on public.candidates for select to authenticated using (user_id = auth.uid());
create policy "candidates insert own" on public.candidates for insert to authenticated with check (user_id = auth.uid());
create policy "candidates update own" on public.candidates for update to authenticated using (user_id = auth.uid());

-- Matches: read own, update state only.
revoke all on public.matches from anon, authenticated;
grant select on public.matches to authenticated;
grant update (state, shown_at) on public.matches to authenticated;
create policy "matches read own" on public.matches for select to authenticated
  using (candidate_id in (select id from public.candidates where user_id = auth.uid()));
create policy "matches update own" on public.matches for update to authenticated
  using (candidate_id in (select id from public.candidates where user_id = auth.uid()));

-- Subscriptions: read own.
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
create policy "subscriptions read own" on public.subscriptions for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Storage buckets
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('snapshots', 'snapshots', false)
on conflict (id) do nothing;

create policy "resumes upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "resumes read own" on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "resumes update own" on storage.objects for update to authenticated
  using (bucket_id = 'resumes' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- Engine functions
-- ---------------------------------------------------------------------------

-- Atomically lease due companies so overlapping schedules never double-scrape.
create or replace function public.claim_due_companies(p_limit integer, p_lease_minutes integer default 90)
returns table (company_id uuid, method text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with due as (
    select c.id
    from public.companies c
    where c.status = 'active'
      and c.health <> 'paused'
      and c.next_scrape_at <= now()
    order by c.next_scrape_at
    limit p_limit
    for update of c skip locked
  )
  update public.companies c
     set next_scrape_at = now() + make_interval(mins => p_lease_minutes)
    from due
   where c.id = due.id
  returning c.id, (select s.method from public.company_sources s where s.company_id = c.id);
end;
$$;

-- Vector shortlist for a candidate with hard filters applied in SQL.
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
language sql stable security definer set search_path = public, extensions as $$
  select j.id, 1 - (j.embedding <=> c.embedding) as similarity
  from public.jobs j
  join public.candidates c on c.id = p_candidate_id
  where j.status = 'active'
    and j.in_region
    and j.embedding is not null
    and c.embedding is not null
    and (p_regions is null or j.regions && p_regions or j.remote_scope = 'global')
    and (p_workplaces is null or j.workplace = any(p_workplaces) or j.workplace = 'unknown')
    and (p_seniorities is null or j.seniority is null or j.seniority = any(p_seniorities))
    and (p_exclude_company_ids is null or not (j.company_id = any(p_exclude_company_ids)))
    and (p_since is null or j.first_seen_at >= p_since)
    and not exists (select 1 from public.matches m where m.candidate_id = p_candidate_id and m.job_id = j.id)
  order by j.embedding <=> c.embedding
  limit p_limit;
$$;

revoke execute on function public.claim_due_companies(integer, integer) from anon, authenticated, public;
revoke execute on function public.shortlist_jobs(uuid, integer, text[], text[], text[], uuid[], timestamptz) from anon, authenticated, public;

-- Cheap aggregates for the admin overview.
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
    'jobs_active', (select count(*) from public.jobs where status = 'active'),
    'jobs_active_in_region', (select count(*) from public.jobs where status = 'active' and in_region),
    'jobs_new_24h', (select count(*) from public.jobs where first_seen_at > now() - interval '24 hours'),
    'jobs_closed_24h', (select count(*) from public.jobs where closed_at > now() - interval '24 hours'),
    'jobs_unenriched', (select count(*) from public.jobs where enriched_at is null and status <> 'closed'),
    'runs_24h', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select status, count(*) n from public.scrape_runs where started_at > now() - interval '24 hours' group by status) r
    ),
    'quarantine_open', (select count(*) from public.quarantine where resolved_at is null),
    'candidates', (select count(*) from public.candidates),
    'waitlist', (select count(*) from public.waitlist)
  );
$$;

revoke execute on function public.admin_overview() from anon, authenticated, public;
