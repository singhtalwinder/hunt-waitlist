-- When the new-matches alert last went out for a candidate. The alert now repeats (at 9am and 6pm local time, only when
-- something new has matched), so each email covers only the matches created since this moment.
alter table public.candidates add column if not exists last_alert_at timestamptz;
