-- Last onboarding drop-off email, and which stage it was for. The hourly job sends at most one email per stall
-- stage, and only after they have been on that stage (or signed up with no progress) for two hours.
alter table public.candidates
  add column if not exists last_nudge_at timestamptz,
  add column if not exists last_nudge_stage text;
