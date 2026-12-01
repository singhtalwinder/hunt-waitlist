-- Admin jobs list: default query is status + newest first.
create index if not exists jobs_status_first_seen_idx on public.jobs (status, first_seen_at desc);
