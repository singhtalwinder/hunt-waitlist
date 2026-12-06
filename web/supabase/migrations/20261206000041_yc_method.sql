-- Y Combinator's job pages (ycombinator.com/companies/{slug}/jobs) as a job source. A source's `ats_slug` is the
-- company's YC slug. Many YC startups hire only through YC and have no careers page of their own.
-- Idempotent: drops and recreates the method check with the previous list plus the new method.
alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'gem', 'rippling', 'hibob', 'jazzhr', 'jobvite', 'zohorecruit', 'paylocity',
    'wantedly', 'green', 'yc',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
