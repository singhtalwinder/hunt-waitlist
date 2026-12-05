-- First time they actually saw job cards (not the matching skeleton), and when we asked for feedback.
-- The 5-minute founder email uses these; shown_at on matches is only set once the real list has rendered.
alter table public.candidates
  add column if not exists matches_seen_at timestamptz,
  add column if not exists feedback_asked_at timestamptz;

-- Existing users who already saw jobs should never get this email, including on a later visit.
update public.candidates c
set feedback_asked_at = now()
where c.feedback_asked_at is null
  and exists (
    select 1 from public.matches m
    where m.candidate_id = c.id
      and m.shown_at is not null
  );

create index if not exists candidates_match_feedback_due_idx
  on public.candidates (matches_seen_at)
  where feedback_asked_at is null and matches_seen_at is not null;
