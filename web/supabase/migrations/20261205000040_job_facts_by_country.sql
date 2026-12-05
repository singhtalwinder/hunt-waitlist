-- Reading postings with the model costs money, and nobody is waiting on a posting in a country no candidate picked.
-- `jobs_needing_facts` takes an optional list of countries so the background reader can stay inside the markets people
-- asked for; matching still reads any shortlisted posting on demand. No list means every country, as before.
--
-- Replaces the one-argument version, so apply this before deploying code that passes `p_countries`.

drop function if exists public.jobs_needing_facts(integer);

create or replace function public.jobs_needing_facts(p_limit integer default 200, p_countries text[] default null)
returns table (id uuid, title text, description text, location_raw text, department text, company_name text)
language sql stable security definer set search_path = public as $$
  select j.id, j.title, j.description, j.location_raw, j.department, c.name
  from public.jobs j
  join public.companies c on c.id = j.company_id
  where j.status = 'active'
    and j.in_region
    and j.description is not null
    and length(j.description) >= 300
    and (p_countries is null or j.countries && p_countries)
    and not exists (select 1 from public.job_facts f where f.job_id = j.id)
  order by j.first_seen_at desc
  limit greatest(p_limit, 0);
$$;

revoke execute on function public.jobs_needing_facts(integer, text[]) from anon, authenticated, public;
grant execute on function public.jobs_needing_facts(integer, text[]) to service_role;
