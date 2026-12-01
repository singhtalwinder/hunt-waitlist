-- Companies found by listing every board on the big ATS vendors (Common Crawl), not by following links.
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl'
  )
);
