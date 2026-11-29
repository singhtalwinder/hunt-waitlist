-- Per-method scrape outcomes since a timestamp. Used by the admin overview and the health alerts.
-- "ok" = no error class; "soft" = suspicious but not failed (empty or sharp drop); "failed" = real errors.
create or replace function public.run_stats(p_since timestamptz)
returns table (method text, total integer, ok integer, soft integer, failed integer, top_error text)
language sql stable security definer set search_path = public as $$
  with runs as (
    select coalesce(r.method, 'none') as method, r.error_class
    from public.scrape_runs r
    where r.started_at >= p_since
  ),
  errors as (
    select runs.method, runs.error_class, count(*) as n,
           row_number() over (partition by runs.method order by count(*) desc) as rn
    from runs
    where runs.error_class is not null and runs.error_class not in ('parse_empty', 'sanity_drop')
    group by runs.method, runs.error_class
  )
  select runs.method,
         count(*)::integer as total,
         count(*) filter (where runs.error_class is null)::integer as ok,
         count(*) filter (where runs.error_class in ('parse_empty', 'sanity_drop'))::integer as soft,
         count(*) filter (where runs.error_class is not null and runs.error_class not in ('parse_empty', 'sanity_drop'))::integer as failed,
         (select e.error_class from errors e where e.method = runs.method and e.rn = 1) as top_error
  from runs
  group by runs.method
  order by total desc;
$$;

revoke execute on function public.run_stats(timestamptz) from anon, authenticated, public;
