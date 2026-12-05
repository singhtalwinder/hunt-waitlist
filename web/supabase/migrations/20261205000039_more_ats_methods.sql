-- More ATS boards as job sources: Gem, Rippling, HiBob, JazzHR, Jobvite, Zoho Recruit and Paylocity.
-- A source's `ats_slug` is the company's id on that vendor (for Paylocity, the company GUID); Zoho Recruit also
-- keeps its regional domain in `config.tld`.
-- Idempotent: drops and recreates the method check with the previous list plus the new methods.
alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'gem', 'rippling', 'hibob', 'jazzhr', 'jobvite', 'zohorecruit', 'paylocity',
    'wantedly', 'green',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
