-- Parallel evaluation workers need a lease so they don't all pick the same unevaluated rows.
alter table public.companies add column if not exists evaluation_claimed_at timestamptz;

-- Atomically take the next unevaluated candidates, in the order the caller ranked them.
-- SKIP LOCKED lets a second worker continue down the same list instead of colliding.
create or replace function public.claim_evaluation_candidates(
  p_ids uuid[],
  p_limit integer,
  p_lease_minutes integer default 90
)
returns table (
  company_id uuid,
  domain text,
  discovered_from text,
  industry text,
  region text
)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if p_ids is null or cardinality(p_ids) = 0 or p_limit <= 0 then
    return;
  end if;

  return query
  with due as (
    select c.id
    from public.companies c
    where c.id = any(p_ids)
      and c.status = 'candidate'
      and c.evaluated_at is null
      and (c.evaluation_claimed_at is null or c.evaluation_claimed_at < now() - make_interval(mins => p_lease_minutes))
    order by array_position(p_ids, c.id)
    limit p_limit
    for update of c skip locked
  )
  update public.companies c
     set evaluation_claimed_at = now()
    from due
   where c.id = due.id
  returning c.id, c.domain, c.discovered_from, c.industry, c.region;
end;
$$;

revoke execute on function public.claim_evaluation_candidates(uuid[], integer, integer) from anon, authenticated, public;
grant execute on function public.claim_evaluation_candidates(uuid[], integer, integer) to service_role;
