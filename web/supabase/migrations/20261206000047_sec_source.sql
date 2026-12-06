-- Listed companies, the large employers.
--
-- 1. discovered_from gains 'sec' (the SEC's list of Nasdaq and NYSE issuers); discovery_cursors already holds where the
--    walk down that list got to. Keeps every value the check already allowed.
--    The table is created here too (same definition and `if not exists`, as in board_listing_sources), so this
--    migration stands on its own.
-- 2. companies.listed: the company is listed on a stock exchange (Wikidata's exchange statement or the SEC's list).
--    Whatever source first found a company, this says it is a big employer: evaluation reads those first, with the
--    browser, a model and the AI-guided agent, and re-reads the ones rejected before that was so.
-- Apply this before deploying the code that writes the value.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl',
    'user_submission', 'wantedly',
    'wayback', 'workable_search', 'web_search',
    'sec'
  )
);

alter table public.companies add column if not exists listed boolean not null default false;
create index if not exists companies_listed_idx on public.companies (id) where listed;

create table if not exists public.discovery_cursors (
  name text primary key,
  cursor jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.discovery_cursors enable row level security;
