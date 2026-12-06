-- More ways to list every company on an ATS vendor, beyond the newest Common Crawl crawls:
--
-- 1. discovered_from gains 'wayback' (the Wayback Machine's URL index, which still has vendors that now block Common
--    Crawl, such as Lever), 'workable_search' (Workable's own job search across all its customers) and 'web_search'
--    (a search engine's `site:` results). Keeps every value the check already allowed.
-- 2. discovery_cursors: where each long walk (the Common Crawl archive, the Wayback index, Workable's search, the search
--    engine query plan) got to, so a scheduled run carries on from there instead of starting over.
--
-- Apply this before deploying the code that writes these values.

alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl',
    'user_submission', 'wantedly',
    'wayback', 'workable_search', 'web_search'
  )
);

create table if not exists public.discovery_cursors (
  name text primary key,
  cursor jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.discovery_cursors enable row level security;
