-- verify-delist rotates through pending jobs instead of re-checking the same oldest batch forever.
alter table public.jobs add column if not exists verified_at timestamptz;

create index if not exists jobs_pending_verify_idx on public.jobs (verified_at nulls first) where status = 'pending_delist';
