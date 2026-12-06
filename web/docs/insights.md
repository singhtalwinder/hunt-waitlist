# Hiring insights

Hunt turns its job data into posts for X and public reports at `/insights`, daily to yearly. This file is the operating manual: what the data can and cannot say, how a report is built, and how to run it.

## How it works

```
jobs (+ job_events, long_listed, job_lineage)
  -> SQL: insight_stats / insight_friction / insight_snapshot   (aggregation in Postgres)
  -> src/lib/insights/findings/*    each returns Finding[]       (numbers + neutral wording + chart spec)
  -> src/lib/insights/rank.ts       picks the best, avoids repeats
  -> src/lib/insights/report.ts     builds the frozen payload     (insight_reports, status = draft)
  -> email draft (copy-ready X text + PNG card)  and  /admin/insights (approve / publish / regenerate)
  -> /insights/...                  public pages, RSS, JSON-LD, dataset downloads
```

Everything runs in Trigger.dev (`src/trigger/insights.ts`). X is posted by hand from the emailed draft; there is no X API.

| Cadence | Task | Output |
| --- | --- | --- |
| Daily 00:10 UTC | `insights-snapshot` | Stores the stock of open roles per scope in `insight_daily` |
| Daily | `insights-daily` | One X post draft with a card (rotating weekday theme). No SEO page |
| Weekly (Mon) | `insights-weekly` | Hiring Pulse: X thread + card, `/insights/weekly/<ISO week>` |
| Monthly / quarterly / yearly | `insights-monthly` etc. | Longer report with cover card, dataset download |

## Data audit (what the data can support)

Findings from auditing production before building. They shaped every rule below.

1. **Time axis is the employer's `posted_at`.** Never `first_seen_at`: Hunt is new, jobs are not. A job Hunt first saw today may have been posted weeks ago. Hunt ingests roles up to 56 days old, so a period report counts jobs by when the employer posted them, whenever Hunt found them.
2. **Jobs are never deleted.** Closed roles stay in `jobs`, so history accumulates and a past period can be rebuilt. The one thing that cannot be rebuilt is the stock of open roles on a past day, hence `insight_daily`.
3. **Hunt cannot know who was hired.** Nobody reports it. A role disappearing from a careers page is "taken down", not "filled". What can be observed: roles that stay listed a long time, roles re-listed with a later date, and roles whose title or pay changed. These are neutral signals of hiring friction, never proof that an employer is struggling.
4. **Three gaps in the original scraper**, closed in Stage 0 (`job_events`, `long_listed`, `job_lineage`):
   - edits, reopens and date bumps were not recorded;
   - postings older than the age cap were dropped, so the longest-listed roles were invisible;
   - reposts under a new URL were not linked to the original.
5. **Workday dates are relative** ("Posted 30+ Days Ago"), so they move every scrape. Workday is excluded from date-change tracking and from every friction metric.
6. **Hunt's own closures are not employer behaviour.** `close_reason` starting `older_than_` is Hunt's age rule (the cap has been 28, 90, then 56 days). These are never counted as taken down by the employer, and reopens caused by a cap change are ignored.
7. **Pay is sparse and skewed.** Only about 10% of roles state pay, and a single employer posting hundreds of identical roles can dominate a median. Hence the dedupe and per-employer caps below.
8. **Recruiters distort everything.** Staffing firms post on behalf of others. They are excluded from every figure.
9. **Evergreen postings** ("General application", "Talent pool", the same title posted 10+ times by one employer) are not real openings and are excluded from friction metrics.

## Scope: the US

Every report covers roles located in the US (`REPORT_COUNTRY` in `src/lib/insights/scope.ts`; set it to `null` for every country). Most of Hunt's roles are in the US, and pay, remote share and role mix are not comparable across countries: outside the US, pay rests on a handful of stated salaries. The scope is applied in SQL (`p_country` on `insight_stats`, `insight_friction` and `insight_snapshot`), so every figure, card, snapshot and dataset describes the same set of roles. A role listed in several countries counts if the US is one of them. Headlines say "in the US", cards and datasets carry "US", and country-versus-country findings are dropped.

The PostgREST role times statements out at 8 seconds, so these functions carry their own `statement_timeout` of 120 seconds.

## Rules every report follows

- **Like-for-like.** Hunt keeps adding employers, so a raw count this week vs last week is inflated by coverage. Counts compared across periods use the **cohort**: only employers Hunt was already tracking before the baseline period began (`p_cohort_before`). Shares and mixes are valid over the whole window.
- **Minimum samples.** 20 roles for a share or ranking, 15 disclosed salaries for a pay figure. Below that the finding is dropped, not softened.
- **Medians and quartiles only** for pay. No means. Pay is the midpoint of the stated range, converted to USD at the rates stored on the report (`rates_used`), limited to a plausible annual USD 10,000 to 1,000,000. Identical pay for the same company and title counts once, and one employer contributes at most 3 pay figures per role family.
- **Disclosure caveat.** Every pay finding says it covers only roles that state pay, and states how many.
- **Neutral wording.** "Listed", "stayed up", "re-listed", "taken down". Never "hired", "filled", "can't hire", "layoffs". Prefer aggregates to naming employers.
- **Every number is traceable.** Findings build headlines from a number bag; a headline containing a figure that is not in the bag fails the build.
- **Frozen.** A report is written to `insight_reports` once and never recomputed unless an admin regenerates it, so published numbers do not drift. Corrections are listed on the methodology page.
- **No repeats.** The ranker penalises finding ids used in recent reports.
- **Employer names.** Names scraped from page titles are sometimes slogans; cards show the domain's name when the name shares no word with the domain (`employerName`).
- **Footer on every card.** "Source: Hunt, N roles at M employers · hunt.careers".

## Running it

```bash
npm run insights:preview -- weekly            # build the latest complete week, print it, write PNGs, send nothing
npm run insights:preview -- monthly 2026-11
npm run history:check                          # health of the job_events / long_listed / lineage capture
```

Environment: `TWEET_EMAIL`, `TWEET_RESEND_API_KEY` (draft emails), `NEXT_PUBLIC_SITE_URL` (absolute card URLs in the email). Drafts are idempotent per period (`insights:weekly:2026-W49`).

## Operating notes

- Friction metrics only start meaning something after the Stage 0 scrape changes have been deployed and have run for a few weeks. Before that `job_events` holds only backfilled closures. The report builder omits friction findings until `long_listed` holds at least 500 rows (`frictionCaptureLive`), because Hunt's 56-day age cap otherwise makes "listed 60+ days" read near zero for the wrong reason.
- The per-role trend pages (`/insights/roles/<slug>`, `src/lib/insights/evergreen.ts`) return 404 and stay out of the sitemap until `insight_daily` holds at least 56 days and 75% of them have a snapshot. Pay shows only in weeks with 15 or more stated salaries. They draw on the family rows the daily `insights-snapshot` writes, which are US-only.
- Friction ("listed right now") is a snapshot, so it is included only in a report built within 10 days of its period ending (`FRICTION_FRESH_DAYS`). Rebuilding an old period leaves those findings out rather than presenting today's stock as that period's.
- Admin: `/admin/insights` lists reports, builds one on demand (`insights-generate` task), and the report page publishes, unpublishes, rebuilds a draft, re-sends the email and previews the public page. Published reports are never overwritten.
- Known limits: franchise employers (one US pizza chain is about a quarter of weekly new roles) skew "who is hiring" and the role mix, and some scraped company names are poor even after `employerName`. There is no US state or city breakdown yet (`job_cities` covers metros only).
- If the audit above changes (new ATS with relative dates, a new age cap), update `tracksPostingDates` and `isAgeRuleReason` in `src/lib/engine/history.ts` first.
