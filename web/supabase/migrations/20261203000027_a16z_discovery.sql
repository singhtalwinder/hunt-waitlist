-- Companies found on a16z's public portfolio page (a16z.com/portfolio).
alter table public.companies drop constraint if exists companies_discovered_from_check;
alter table public.companies add constraint companies_discovered_from_check check (
  discovered_from in (
    'seed', 'yc', 'a16z', 'outbound_link', 'ats_probe', 'manual',
    'hn_hiring', 'simplify', 'remote_in_tech',
    'industry_seeds', 'wikidata', 'common_crawl'
  )
);
