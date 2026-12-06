-- One honest answer to "what state is everything in", computed in the database over every row (the overview used to
-- read the first 1,000 companies, so every number on it was a fraction of the truth).
--
-- Every company and every job that isn't closed lands in exactly one bucket, with a reason:
--
--   companies  live      scraping works (active, healthy or degraded)
--              pending   will move on its own: candidate not evaluated yet, or approved and waiting for its first scrape
--              stuck     needs a person or a new approach: evaluated but not approved, broken or paused scraping
--              rejected  decided against (not stuck, just out of the funnel)
--   jobs       live      active, in a market we serve, enriched
--              pending   on its way: in the enrichment queue (under 6 hours) or being checked before it closes
--              stuck     enrichment failed or has waited over 6 hours, or has been gone from the listing for 3+ days
--                        without the close check settling it
--              excluded  active but outside the markets we serve
--
-- `reason` is a stable code the admin page turns into words; for enrichment failures it is `error:` plus the message.

create or replace function public.admin_pipeline()
returns table (entity text, bucket text, reason text, n integer)
language sql stable security definer set search_path = public as $$
  with co as (
    select
      case
        when c.status = 'rejected' then 'rejected'
        when c.status = 'paused' then 'stuck'
        when c.status = 'active' and c.health in ('broken', 'paused') then 'stuck'
        when c.status = 'active' and c.last_scraped_at is null then 'pending'
        when c.status = 'active' then 'live'
        when c.evaluated_at is null then 'pending'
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
          case
            when lr.status is null then 'scrape_unknown'
            when lr.status = 'suspect_empty' or lr.error_class = 'parse_empty' then 'scrape_empty'
            when lr.status = 'sanity_drop' then 'scrape_sanity_drop'
            else 'scrape_' || coalesce(lr.error_class, 'unknown')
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
    left join lateral (
      select r.status, r.error_class
      from public.scrape_runs r
      where c.status = 'active' and c.health in ('broken', 'paused') and r.company_id = c.id and r.status <> 'dry_run'
      order by r.started_at desc
      limit 1
    ) lr on true
  ), jb as (
    select
      case
        when j.enrich_error is not null then 'stuck'
        when j.status = 'pending_delist' then case when j.last_seen_at < now() - interval '3 days' then 'stuck' else 'pending' end
        when j.enriched_at is null then case when j.updated_at < now() - interval '6 hours' then 'stuck' else 'pending' end
        when j.in_region is false then 'excluded'
        else 'live'
      end as bucket,
      case
        when j.enrich_error is not null then 'error:' || left(j.enrich_error, 80)
        when j.status = 'pending_delist' then
          case
            when j.last_seen_at >= now() - interval '3 days' then 'closing'
            when j.verified_at is null then 'close_unchecked'
            else 'close_page_open'
          end
        when j.enriched_at is null then
          case
            when j.updated_at < now() - interval '6 hours' then 'enrich_waiting'
            when j.description is null then 'fetching_description'
            else 'enrich_queue'
          end
        when j.in_region is false then 'out_of_region'
        when j.embedding is null then 'not_embedded'
        else 'embedded'
      end as reason
    from public.jobs j
    where j.status <> 'closed'
  )
  select 'companies'::text, bucket, reason, count(*)::integer from co group by bucket, reason
  union all
  select 'jobs'::text, bucket, reason, count(*)::integer from jb group by bucket, reason;
$$;

revoke execute on function public.admin_pipeline() from anon, authenticated, public;
grant execute on function public.admin_pipeline() to service_role;
