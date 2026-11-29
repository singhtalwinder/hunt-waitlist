-- Waitlist signups from the marketing site.
-- Anonymous visitors may insert rows and read back only the generated id,
-- never names or emails.

create extension if not exists pgcrypto;

create table if not exists public.waitlist (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  email text not null unique check (char_length(email) between 3 and 320),
  created_at timestamptz not null default now()
);

create table if not exists public.waitlist_details (
  id uuid primary key default gen_random_uuid(),
  waitlist_id uuid not null references public.waitlist(id) on delete cascade,
  field text,
  seniority text,
  expected_pay integer,
  country text,
  work_type text[],
  role_type text[],
  created_at timestamptz not null default now()
);

create index if not exists waitlist_details_waitlist_id_idx on public.waitlist_details (waitlist_id);

alter table public.waitlist enable row level security;
alter table public.waitlist_details enable row level security;

revoke all on public.waitlist from anon, authenticated;
revoke all on public.waitlist_details from anon, authenticated;

grant insert (name, email) on public.waitlist to anon, authenticated;
grant select (id) on public.waitlist to anon, authenticated;
grant insert (waitlist_id, field, seniority, expected_pay, country, work_type, role_type)
  on public.waitlist_details to anon, authenticated;

drop policy if exists "waitlist insert" on public.waitlist;
create policy "waitlist insert" on public.waitlist
  for insert to anon, authenticated with check (true);

drop policy if exists "waitlist read id" on public.waitlist;
create policy "waitlist read id" on public.waitlist
  for select to anon, authenticated using (true);

drop policy if exists "waitlist details insert" on public.waitlist_details;
create policy "waitlist details insert" on public.waitlist_details
  for insert to anon, authenticated with check (true);
