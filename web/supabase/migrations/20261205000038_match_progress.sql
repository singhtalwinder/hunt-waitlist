-- Where a matching run is, with real counts, so the "finding your matches" screen can narrate it.
-- A separate table because candidates.updated_at is a stall clock and every write to candidates moves it.
create table if not exists public.match_progress (
  candidate_id uuid primary key references public.candidates(id) on delete cascade,
  run_started_at timestamptz not null default now(),
  progress jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.match_progress enable row level security; -- service role only, like the other engine tables
