-- What a job title means, read once by the model and remembered.
--
-- The rule-based title reader (`engine/title-profile.ts`) only recognises titles built from words it knows. Most of
-- the rest is not unusual, just unlisted: "Planner/Buyer", "HSEQ Advisor", "Conseiller juridique (H/F)". Instead of
-- growing a word list forever, the titles the rules are unsure about are labelled by the fast model in batches and
-- stored here, keyed by the lower-cased title. A new title costs one batch slot, once, in any language.
--
-- `confidence = 'low'` is kept on purpose: it means "the model could not tell either", and stops that title from being
-- sent again. Matching treats it as unknown, which never rules a job in or out.
--
-- This is its own table for the same reason `job_facts` and `job_cities` are: `jobs` carries an HNSW vector index,
-- so writing to it row by row is slow. Matching joins these labels in at read time instead.

create table if not exists public.title_profiles (
  title_key text primary key,
  family text not null,
  shape text not null check (shape in ('ic', 'function_manager', 'generalist', 'functional_exec')),
  seniority text,
  confidence text not null check (confidence in ('high', 'low')),
  model text not null,
  labelled_at timestamptz not null default now()
);

alter table public.title_profiles enable row level security; -- service role only, like the other engine tables

-- Titles of live postings that still have no label, newest first. The key matches `titleKey()` in TypeScript:
-- lower(btrim(title)). Only postings the rules left as 'other' are considered; a rule hit needs no model.
create or replace function public.titles_needing_profile(p_limit integer default 500)
returns table (title text)
language sql stable security definer set search_path = public as $$
  select min(j.title) as title
  from public.jobs j
  where j.status = 'active'
    and j.in_region
    and j.role_family = 'other'
    and not exists (select 1 from public.title_profiles t where t.title_key = lower(btrim(j.title)))
  group by lower(btrim(j.title))
  order by max(j.first_seen_at) desc
  limit greatest(p_limit, 0);
$$;

revoke execute on function public.titles_needing_profile(integer) from anon, authenticated, public;
grant execute on function public.titles_needing_profile(integer) to service_role;
