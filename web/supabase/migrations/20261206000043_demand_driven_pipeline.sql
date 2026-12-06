-- Spend where candidates are. Jobs in countries nobody picked are still scraped and stored, but titles are only labelled
-- (and, in code, jobs only embedded) where someone could be shown them, and employers are scraped more often when their
-- roles are wanted and less often when they aren't.
--
-- 1. titles_needing_profile() takes the wanted countries (and the remote scopes they reach), like jobs_needing_facts.
-- 2. companies.in_demand: whether a candidate could be shown this employer's roles. Null until first computed, which
--    keeps the company's own interval. Set by refresh_company_demand(), from the scheduled countries refresh.
--
-- Replaces the one-argument titles_needing_profile, so apply this before deploying code that passes `p_countries`.

drop function if exists public.titles_needing_profile(integer);

create or replace function public.titles_needing_profile(p_limit integer default 500, p_countries text[] default null, p_scope_regions text[] default null)
returns table (title text)
language sql stable security definer set search_path = public as $$
  select min(j.title) as title
  from public.jobs j
  where j.status = 'active'
    and j.in_region
    and j.role_family = 'other'
    and (
      p_countries is null
      or j.countries && p_countries
      or (j.workplace = 'remote' and (j.remote_scope is null or j.remote_scope = 'global' or j.remote_scope = any(coalesce(p_scope_regions, '{}'))))
    )
    and not exists (select 1 from public.title_profiles t where t.title_key = lower(btrim(j.title)))
  group by lower(btrim(j.title))
  order by max(j.first_seen_at) desc
  limit greatest(p_limit, 0);
$$;

revoke execute on function public.titles_needing_profile(integer, text[], text[]) from anon, authenticated, public;
grant execute on function public.titles_needing_profile(integer, text[], text[]) to service_role;

alter table public.companies add column if not exists in_demand boolean;

-- An employer is in demand when it is based in a wanted country or has a live role someone could be shown there (or
-- remotely within reach). One that just became wanted is made due now, so a new candidate's countries are read today
-- rather than whenever the slow cadence comes round. Returns how many companies changed.
create or replace function public.refresh_company_demand(p_countries text[], p_scope_regions text[] default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  changed integer;
begin
  with flagged as (
    select c.id,
           (
             c.country = any(p_countries)
             or exists (
               select 1 from public.jobs j
               where j.company_id = c.id
                 and j.status = 'active'
                 and (
                   j.countries && p_countries
                   or (j.workplace = 'remote' and (j.remote_scope is null or j.remote_scope = 'global' or j.remote_scope = any(coalesce(p_scope_regions, '{}'))))
                 )
             )
           ) as wanted
    from public.companies c
    where c.status = 'active'
  )
  update public.companies c
     set in_demand = f.wanted,
         next_scrape_at = case when f.wanted and c.in_demand = false then least(c.next_scrape_at, now()) else c.next_scrape_at end
    from flagged f
   where c.id = f.id
     and c.in_demand is distinct from f.wanted;
  get diagnostics changed = row_count;
  return changed;
end;
$$;

revoke execute on function public.refresh_company_demand(text[], text[]) from anon, authenticated, public;
grant execute on function public.refresh_company_demand(text[], text[]) to service_role;
