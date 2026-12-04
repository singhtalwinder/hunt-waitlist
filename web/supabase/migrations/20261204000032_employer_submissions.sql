-- Candidates can tell us where they want to work: they paste a company's careers URL, Hunt checks it and, if it
-- has a readable job list, starts tracking it. Each submission is a verified discovery lead for markets where our
-- company lists are thin. Idempotent: safe to run twice.

create table if not exists public.employer_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  candidate_id uuid references public.candidates(id) on delete set null,
  -- What was recorded after normalising: an https URL. Never fetched until a server worker has re-validated it.
  submitted_url text not null check (char_length(submitted_url) <= 2048),
  -- The dedupe key. A site's registrable domain, or `<slug>.<ats>.invalid` for a bare ATS board link
  -- whose company we only learn once the board has been read.
  domain text not null check (char_length(domain) <= 255),
  company_name text check (char_length(company_name) <= 120),
  company_id uuid references public.companies(id) on delete set null,
  status text not null default 'pending' check (
    status in ('pending', 'checking', 'added', 'already_tracked', 'no_jobs_found', 'rejected', 'failed')
  ),
  -- Plain-language outcome, shown to the person who submitted it.
  detail text,
  jobs_found integer check (jobs_found is null or jobs_found >= 0),
  created_at timestamptz not null default now(),
  checked_at timestamptz
);

-- One row per person and site. A second paste of the same site is the same lead, not a new one.
create unique index if not exists employer_submissions_user_domain_key on public.employer_submissions (user_id, domain);
-- Rate limiting counts a person's recent rows; the admin list reads newest first.
create index if not exists employer_submissions_user_created_idx on public.employer_submissions (user_id, created_at desc);
create index if not exists employer_submissions_created_idx on public.employer_submissions (created_at desc);
create index if not exists employer_submissions_company_idx on public.employer_submissions (company_id) where company_id is not null;

alter table public.employer_submissions enable row level security;

-- People read their own submissions. Every write goes through server code with the service role, which is what
-- enforces the daily limit and validates the URL; no direct insert grant means that can't be bypassed.
revoke all on public.employer_submissions from anon, authenticated;
grant select on public.employer_submissions to authenticated;

drop policy if exists "employer submissions read own" on public.employer_submissions;
create policy "employer submissions read own" on public.employer_submissions
  for select to authenticated using (user_id = auth.uid());

-- Companies that came from a person's submission are labelled so the admin area can tell them apart.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl',
    'user_submission'
  )
);
