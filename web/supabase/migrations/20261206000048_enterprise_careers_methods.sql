-- Job sources for large employers whose careers sites are not one of the shared ATS products:
--   eightfold  Eightfold "PCSX" careers sites on the employer's own host (NVIDIA, Microsoft, ...). `config` holds the
--              host and the employer's `domain`; the source's `ats_slug` is that domain.
--   apple      jobs.apple.com
--   google     google.com/about/careers (`config.companies` picks the Alphabet brands to keep)
--   amazon     amazon.jobs
-- Idempotent: drops and recreates the method check with the previous list plus the new methods.
-- Apply this before deploying the code that writes these values.
alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'gem', 'rippling', 'hibob', 'jazzhr', 'jobvite', 'zohorecruit', 'paylocity',
    'wantedly', 'green', 'yc',
    'eightfold', 'apple', 'google', 'amazon',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
