-- Discovery v2: new company sources, a hint carried from discovery into evaluation, and the
-- careers / job-list pages found on each company's own site.

-- New places companies are discovered from.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in ('seed', 'yc', 'outbound_link', 'ats_probe', 'manual', 'hn_hiring', 'simplify', 'remote_in_tech')
);

-- A recipe a discovery source already knows (e.g. the ATS board in a job listing). Evaluation
-- proves it before guessing; it is not the company's recipe until detection saves it.
alter table public.companies add column if not exists discovery_hint jsonb;

-- Careers landing pages, job-list pages, ATS boards and job-detail sections found by detection.
-- Replaced wholesale each time a company is (re-)detected; the scrape recipe carries what it needs.
create table if not exists public.company_pages (
  company_id uuid not null references public.companies(id) on delete cascade,
  url text not null,
  kind text not null check (kind in ('careers_home', 'job_listing', 'ats_board', 'job_section')),
  source text not null check (source in ('seed', 'homepage', 'sitemap', 'subdomain', 'common_path', 'followed')),
  job_count integer,
  discovered_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (company_id, url)
);

-- Service-role only, like the other engine tables.
alter table public.company_pages enable row level security;
