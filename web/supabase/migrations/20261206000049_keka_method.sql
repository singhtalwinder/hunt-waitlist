-- Keka Hire careers sites (`{company}.keka.com/careers`). The source's `ats_slug` is the subdomain.
-- Idempotent: drops and recreates the method check with the previous list plus the new method.
-- Apply this before deploying the code that writes this value.
alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'gem', 'rippling', 'hibob', 'jazzhr', 'jobvite', 'zohorecruit', 'paylocity', 'keka',
    'wantedly', 'green', 'yc',
    'eightfold', 'apple', 'google', 'amazon',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
