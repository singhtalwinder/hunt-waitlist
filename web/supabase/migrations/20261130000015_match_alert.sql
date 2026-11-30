-- "Let me know when there's more jobs with my preferences", from the empty matches page. A one-time alert: nightly
-- matching emails the person as soon as new matches they can see exist, then clears this. Separate from
-- email_frequency, which is the weekly digest (and sends "no strong fits" emails when there is nothing).
alter table public.candidates
  add column if not exists notify_when_matches boolean not null default false;
