-- The admin overview's counts and the lists behind them now read the same two views, so a number and the rows you
-- open from it can never disagree. Each company and each non-closed job is in exactly one bucket, with a reason.
--
-- A thing is STUCK only when nothing will move it without a person. Whatever a scheduled run will pick up again is
-- PENDING, however long it has waited:
--
--   companies  live      active and scraping (healthy or degraded)
--              pending   candidate not evaluated yet; a timed-out evaluation (retried automatically); approved and
--                        waiting for its first scrape; a broken scraper (backs off, re-detects its source, retries)
--              stuck     evaluated but never approved; a scraper paused after 10 failures; paused by an admin
--              rejected  decided against
--   jobs       live      active, in a market we serve, enriched
--              pending   waiting for enrichment (every 15 minutes, oldest first); missing from the listing and
--                        waiting to be checked and closed (hourly)
--              stuck     enrichment failed (it is not retried: the job is marked enriched with the error)
--              excluded  active but outside the markets we serve
--
-- `reason` is a stable code the admin page turns into words; for enrichment failures it is `error:` plus the message.

-- Push a company to the front of the evaluation queue. Cleared when the evaluation worker takes it.
alter table public.companies add column if not exists evaluate_first boolean not null default false;
create index if not exists companies_evaluate_first_idx on public.companies (id) where evaluate_first and status = 'candidate' and evaluated_at is null;

create or replace view public.admin_company_state as
select
  c.id,
  c.name,
  c.domain,
  c.website,
  c.region,
  c.country,
  c.status,
  c.health,
  c.consecutive_failures,
  c.active_job_count,
  c.review_reason,
  c.discovered_from,
  c.evaluated_at,
  c.last_scraped_at,
  c.last_success_at,
  c.next_scrape_at,
  c.careers_url,
  c.evaluate_first,
  s.method,
  s.ats_slug,
  s.url as source_url,
  lr.error as last_error,
  lr.started_at as last_run_at,
  case
    when c.status = 'rejected' then 'rejected'
    when c.status = 'paused' then 'stuck'
    when c.status = 'active' and c.health = 'paused' then 'stuck'
    when c.status = 'active' and c.health = 'broken' then 'pending'
    when c.status = 'active' and c.last_scraped_at is null then 'pending'
    when c.status = 'active' then 'live'
    when c.evaluated_at is null then 'pending'
    when c.review_reason like 'Evaluation error:%' then 'pending'
    else 'stuck'
  end as bucket,
  case
    when c.status = 'rejected' then
      case
        when c.review_reason ilike '%no job source%' or c.review_reason ilike '%no scrape source%' then 'no_source'
        when c.review_reason like 'Site unreachable%' then 'unreachable'
        when c.review_reason like 'None of the %usable location%' then 'no_location'
        when c.review_reason like 'Could not find the company website%' then 'no_website'
        when c.review_reason like 'Board not found%' then 'board_gone'
        when c.review_reason like 'Recruitment or staffing%' then 'agency'
        else 'other'
      end
    when c.status = 'paused' then 'paused_by_admin'
    when c.status = 'active' and c.health in ('broken', 'paused') then
      c.health || '_' ||
      case
        when lr.status is null then 'unknown'
        when lr.status = 'suspect_empty' or lr.error_class = 'parse_empty' then 'empty'
        when lr.status = 'sanity_drop' then 'sanity_drop'
        else coalesce(lr.error_class, 'unknown')
      end
    when c.status = 'active' and c.last_scraped_at is null then 'first_scrape'
    when c.status = 'active' then
      case when c.health = 'degraded' then 'degraded' when c.active_job_count = 0 then 'no_jobs' else 'ok' end
    when c.evaluated_at is null then 'unevaluated'
    else
      case
        when c.review_reason like 'Source is a guess%' then 'guess'
        when c.review_reason like 'Evaluation error:%' then 'timeout'
        when c.review_reason like '%no adapter yet%' then 'unsupported'
        when c.review_reason like 'Job source found but no open roles%' or c.review_reason like 'Careers page says there are no open roles%' then 'empty'
        when c.review_reason like 'No readable job source%' or c.review_reason like 'Careers page found%' then 'unreadable'
        when c.review_reason like 'Recruitment or staffing%' then 'agency'
        else 'other'
      end
  end as reason
from public.companies c
left join public.company_sources s on s.company_id = c.id
left join lateral (
  select r.status, r.error_class, r.error, r.started_at
  from public.scrape_runs r
  where c.status = 'active' and c.health in ('broken', 'paused') and r.company_id = c.id and r.status <> 'dry_run'
  order by r.started_at desc
  limit 1
) lr on true;

create or replace view public.admin_job_state as
select
  j.id,
  j.title,
  j.url,
  j.company_id,
  c.name as company_name,
  c.domain as company_domain,
  j.location_raw,
  j.status,
  j.in_region,
  j.enriched_at,
  j.enrich_error,
  j.first_seen_at,
  j.last_seen_at,
  j.updated_at,
  j.missing_count,
  j.verified_at,
  (j.embedding is null) as no_embedding,
  case
    when j.enrich_error is not null then 'stuck'
    when j.status = 'pending_delist' then 'pending'
    when j.enriched_at is null then 'pending'
    when j.in_region is false then 'excluded'
    else 'live'
  end as bucket,
  case
    when j.enrich_error is not null then 'error:' || left(j.enrich_error, 80)
    when j.status = 'pending_delist' then case when j.last_seen_at < now() - interval '3 days' then 'closing_overdue' else 'closing' end
    when j.enriched_at is null then
      case
        when j.updated_at < now() - interval '6 hours' then 'enrich_backlog'
        when j.description is null then 'fetching_description'
        else 'enrich_queue'
      end
    when j.in_region is false then 'out_of_region'
    when j.embedding is null then 'not_embedded'
    else 'embedded'
  end as reason
from public.jobs j
join public.companies c on c.id = j.company_id
where j.status <> 'closed';

-- Views in `public` are readable by anon through the API unless this says otherwise.
revoke all on public.admin_company_state from anon, authenticated, public;
revoke all on public.admin_job_state from anon, authenticated, public;
grant select on public.admin_company_state to service_role;
grant select on public.admin_job_state to service_role;

create or replace function public.admin_pipeline()
returns table (entity text, bucket text, reason text, n integer)
language sql stable security definer set search_path = public as $$
  select 'companies'::text, bucket, reason, count(*)::integer from public.admin_company_state group by bucket, reason
  union all
  select 'jobs'::text, bucket, reason, count(*)::integer from public.admin_job_state group by bucket, reason;
$$;

revoke execute on function public.admin_pipeline() from anon, authenticated, public;
grant execute on function public.admin_pipeline() to service_role;
