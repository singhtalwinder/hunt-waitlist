-- Job-board company pages as job sources: Wantedly (wantedly.com) and Green (green-japan.com).
-- A source's `ats_slug` is the company slug on Wantedly, or the numeric company id on Green.
-- Idempotent: drops and recreates the method check with the previous list plus the new methods.
alter table public.company_sources drop constraint if exists company_sources_method_check;
alter table public.company_sources add constraint company_sources_method_check check (
  method in (
    'greenhouse', 'lever', 'ashby', 'workable', 'smartrecruiters', 'recruitee', 'workday',
    'oracle', 'icims', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr',
    'wantedly', 'green',
    'jsonld', 'sitemap', 'html', 'browser', 'llm'
  )
);
