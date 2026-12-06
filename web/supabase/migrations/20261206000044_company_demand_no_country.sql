-- refresh_company_demand left in_demand null for a company with no country and no live role within reach (null = any()
-- is null, not false), so those kept the default cadence instead of the slow one.

create or replace function public.refresh_company_demand(p_countries text[], p_scope_regions text[] default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  changed integer;
begin
  with flagged as (
    select c.id,
           (
             coalesce(c.country = any(p_countries), false)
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
