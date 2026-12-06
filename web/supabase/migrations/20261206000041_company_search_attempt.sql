-- When a web search was last used to look for this company's careers page or job board. Each company gets one
-- attempt, and the count over a rolling day keeps the daily search budget (searches are billed per query).
alter table public.companies add column if not exists search_attempted_at timestamptz;
