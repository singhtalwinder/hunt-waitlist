-- Employers found by their own schema.org JobPosting markup (Web Data Commons' per-host list from Common Crawl).
-- discovered_from gains 'jobposting'; every value the check already allowed stays.
-- Apply this before deploying the code that writes the value.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl',
    'user_submission', 'wantedly',
    'wayback', 'workable_search', 'web_search',
    'sec', 'jobposting'
  )
);
