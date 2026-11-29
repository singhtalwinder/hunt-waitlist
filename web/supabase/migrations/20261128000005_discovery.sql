-- Discovery bookkeeping: which companies have had their outbound links scanned, and which
-- candidates have been evaluated (so the review queue only shows evaluated candidates).
alter table public.companies add column if not exists links_scanned_at timestamptz;
alter table public.companies add column if not exists evaluated_at timestamptz;

create index if not exists companies_links_scan_idx on public.companies (links_scanned_at nulls first) where status = 'active';
create index if not exists companies_candidates_idx on public.companies (evaluated_at nulls first) where status = 'candidate';
