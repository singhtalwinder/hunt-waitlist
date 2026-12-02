-- Internal and operator accounts should not appear in the product funnel.

alter table public.profiles
  add column if not exists exclude_from_tracking boolean not null default false;

update public.profiles
set exclude_from_tracking = true
where email ilike '%@hunt.careers'
   or email in ('talwinder2295@gmail.com', 'talwinder@dilivrit.com');

create or replace function public.prepare_profile_tracking() returns trigger
language plpgsql as $$
begin
  if new.email ilike '%@hunt.careers' then
    new.exclude_from_tracking := true;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_prepare_tracking on public.profiles;
create trigger profiles_prepare_tracking before insert or update of email on public.profiles
  for each row execute function public.prepare_profile_tracking();

create or replace function public.track_account_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.exclude_from_tracking then
    return new;
  end if;
  insert into public.product_events (name, user_id)
  values ('account_created', new.id);
  return new;
exception
  when others then
    return new;
end;
$$;

delete from public.product_events e
using public.profiles p
where e.user_id = p.id and p.exclude_from_tracking;

create or replace function public.product_stats(p_since timestamptz)
returns jsonb
language sql stable security definer set search_path = public as $$
  with tracked as (
    select id from public.profiles where not exclude_from_tracking
  ),
  tracked_candidates as (
    select c.* from public.candidates c
    join tracked t on t.id = c.user_id
  ),
  events as (
    select e.name, e.user_id, e.properties
    from public.product_events e
    join tracked t on t.id = e.user_id
    where e.created_at >= p_since
  )
  select jsonb_build_object(
    'accounts', (select count(*) from public.profiles where created_at >= p_since and not exclude_from_tracking),
    'accounts_total', (select count(*) from tracked),
    'started', (select count(*) from tracked_candidates where created_at >= p_since),
    'started_total', (select count(*) from tracked_candidates),
    'onboarded', (select count(*) from tracked_candidates where onboarding_completed_at >= p_since),
    'onboarded_total', (select count(*) from tracked_candidates where onboarding_completed_at is not null),
    'resumes', (select count(*) from tracked_candidates where resume_path is not null and created_at >= p_since),
    'resumes_total', (select count(*) from tracked_candidates where resume_path is not null),
    'resumes_skipped', (
      select count(*) from tracked_candidates
      where onboarding_completed_at >= p_since and resume_path is null
    ),
    'matches', (
      select count(*) from public.matches m
      join tracked_candidates c on c.id = m.candidate_id
      where m.created_at >= p_since and m.verdict <> 'skip'
    ),
    'matches_strong', (
      select count(*) from public.matches m
      join tracked_candidates c on c.id = m.candidate_id
      where m.created_at >= p_since and m.verdict = 'strong'
    ),
    'matches_stretch', (
      select count(*) from public.matches m
      join tracked_candidates c on c.id = m.candidate_id
      where m.created_at >= p_since and m.verdict = 'stretch'
    ),
    'users_matched', (
      select count(distinct m.candidate_id) from public.matches m
      join tracked_candidates c on c.id = m.candidate_id
      where m.created_at >= p_since and m.verdict <> 'skip'
    ),
    'marked_applied', (
      select count(*) from public.matches m
      join tracked_candidates c on c.id = m.candidate_id
      where m.state = 'applied' and m.updated_at >= p_since
    ),
    'digests', (
      select count(*) from public.digests d
      join tracked_candidates c on c.id = d.candidate_id
      where d.sent_at >= p_since and d.status = 'sent'
    ),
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
