-- Onboarding started/completed and resumes already live on candidates. Count those
-- rather than product_events, which only exist from the day tracking shipped.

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
    -- A candidate row is created on the first visit to /app, which is onboarding.
    'started', (select count(*) from public.candidates where created_at >= p_since),
    'started_total', (select count(*) from public.candidates),
    'onboarded', (select count(*) from public.candidates where onboarding_completed_at >= p_since),
    'onboarded_total', (select count(*) from public.candidates where onboarding_completed_at is not null),
    'resumes', (select count(*) from public.candidates where resume_path is not null and created_at >= p_since),
    'resumes_total', (select count(*) from public.candidates where resume_path is not null),
    'resumes_skipped', (
      select count(*) from public.candidates
      where onboarding_completed_at >= p_since and resume_path is null
    ),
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
