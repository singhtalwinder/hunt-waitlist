-- Companies found through Wantedly's public company pages (Japan). Keeps every value the check already allowed,
-- including 'user_submission' from the employer-submission migration.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl',
    'user_submission', 'wantedly'
  )
);
