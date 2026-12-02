-- First-party product events so the admin app can track the candidate funnel
-- (signup → onboarding → matches → apply → return visits) without depending on PostHog.

create table public.product_events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  user_id uuid references public.profiles(id) on delete set null,
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index product_events_name_created_idx on public.product_events (name, created_at desc);
create index product_events_created_idx on public.product_events (created_at desc);
create index product_events_user_idx on public.product_events (user_id, created_at desc);

alter table public.product_events enable row level security;
revoke all on public.product_events from anon, authenticated;

-- Account creation is the start of the funnel. Separate from handle_new_user so a tracking
-- failure can never block signup. Google and email both insert a profile, so both count.
create or replace function public.track_account_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_events (name, user_id)
  values ('account_created', new.id);
  return new;
exception
  when others then
    return new;
end;
$$;

create trigger on_profile_created after insert on public.profiles
  for each row execute function public.track_account_created();

-- Counts for the admin tracking page. Table facts cover history; event facts cover clicks, sessions, steps.
create or replace function public.product_stats(p_since timestamptz)
returns jsonb
language sql stable security definer set search_path = public as $$
  with events as (
    select name, user_id, properties
    from public.product_events
    where created_at >= p_since
  )
  select jsonb_build_object(
    'accounts', (select count(*) from public.profiles where created_at >= p_since),
    'accounts_total', (select count(*) from public.profiles),
    'onboarded', (select count(*) from public.candidates where onboarding_completed_at >= p_since),
    'onboarded_total', (select count(*) from public.candidates where onboarding_completed_at is not null),
    'resumes_total', (select count(*) from public.candidates where resume_path is not null),
    'matches', (select count(*) from public.matches where created_at >= p_since and verdict <> 'skip'),
    'matches_strong', (select count(*) from public.matches where created_at >= p_since and verdict = 'strong'),
    'matches_stretch', (select count(*) from public.matches where created_at >= p_since and verdict = 'stretch'),
    'users_matched', (
      select count(distinct candidate_id) from public.matches
      where created_at >= p_since and verdict <> 'skip'
    ),
    'marked_applied', (select count(*) from public.matches where state = 'applied' and updated_at >= p_since),
    'digests', (select count(*) from public.digests where sent_at >= p_since and status = 'sent'),
    'return_visits', (
      select count(*) from events
      where name = 'matches_checked' and coalesce(properties->>'returning', 'false') = 'true'
    ),
    'return_visit_users', (
      select count(distinct user_id) from events
      where name = 'matches_checked' and coalesce(properties->>'returning', 'false') = 'true'
    ),
    'events', (
      select coalesce(jsonb_object_agg(name, jsonb_build_object('n', n, 'users', users)), '{}'::jsonb)
      from (
        select name, count(*)::int as n, count(distinct user_id)::int as users
        from events
        group by name
      ) e
    ),
    'onboarding_steps', (
      select coalesce(jsonb_agg(jsonb_build_object('step', step, 'n', n, 'users', users)), '[]'::jsonb)
      from (
        select coalesce(properties->>'step', '?') as step, count(*)::int as n, count(distinct user_id)::int as users
        from events
        where name = 'onboarding_step'
        group by 1
      ) s
    )
  );
$$;

revoke execute on function public.product_stats(timestamptz) from anon, authenticated, public;
