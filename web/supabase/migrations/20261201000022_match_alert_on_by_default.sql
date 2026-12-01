-- New-match alerts (9am and 6pm local) are on unless the person turns them off.
alter table public.candidates alter column notify_when_matches set default true;
update public.candidates set notify_when_matches = true where notify_when_matches is distinct from true;
