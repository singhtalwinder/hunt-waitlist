/**
 * Turns the rows of `admin_pipeline()` (entity, bucket, reason, n) into what the admin overview and the pipeline lists
 * show, and says which actions make sense for each reason. The words for each reason code live here, next to the SQL's
 * contract (`admin_company_state` / `admin_job_state`).
 */

export type Entity = 'companies' | 'jobs'
export type Bucket = 'live' | 'pending' | 'stuck' | 'rejected' | 'excluded'

export const ENTITIES: readonly Entity[] = ['companies', 'jobs']
/** The fourth bucket of each entity: not part of the funnel, and not a problem. */
export const OUT_BUCKET: Record<Entity, Bucket> = { companies: 'rejected', jobs: 'excluded' }
export const BUCKETS: Record<Entity, readonly Bucket[]> = {
  companies: ['live', 'pending', 'stuck', 'rejected'],
  jobs: ['live', 'pending', 'stuck', 'excluded'],
}

export interface PipelineRow {
  entity: string
  bucket: string
  reason: string
  n: number
}

export interface ReasonInfo {
  label: string
  hint: string
}

export interface ReasonLine extends ReasonInfo {
  reason: string
  n: number
  href: string
}

export interface BucketSummary {
  bucket: Bucket
  total: number
  href: string
  reasons: ReasonLine[]
}

export interface EntitySummary {
  entity: Entity
  /** live + pending + stuck: the funnel the bar shows. */
  total: number
  live: BucketSummary
  pending: BucketSummary
  stuck: BucketSummary
  /** Companies we decided against, or jobs outside the markets we serve. */
  out: BucketSummary
}

export function pipelineHref(params: { entity: Entity; bucket?: string; reason?: string; q?: string; page?: number }): string {
  const sp = new URLSearchParams({ entity: params.entity })
  if (params.bucket) sp.set('bucket', params.bucket)
  if (params.reason) sp.set('reason', params.reason)
  if (params.q) sp.set('q', params.q)
  if (params.page && params.page > 1) sp.set('page', String(params.page))
  return `/admin/pipeline?${sp.toString()}`
}

/** How a scraper failed, as the last run recorded it. */
const SCRAPE_FAILURES: Record<string, ReasonInfo> = {
  empty: { label: 'returns no jobs', hint: 'It used to return jobs. The recipe or board has likely changed.' },
  blocked: { label: 'blocked by the site', hint: 'The site (often Workday) is refusing our requests.' },
  config: { label: 'board or recipe is wrong', hint: 'The board was not found or the recipe config is invalid.' },
  network: { label: 'network errors', hint: 'Could not connect to the site.' },
  http_4xx: { label: 'site returns 4xx errors', hint: 'The page moved or access was refused.' },
  http_5xx: { label: 'site returns 5xx errors', hint: 'The site is down or failing.' },
  schema_invalid: { label: 'jobs came back malformed', hint: 'The response no longer matches what the extractor expects.' },
  sanity_drop: { label: 'job count dropped sharply', hint: 'Treated as a bad read, so nothing was delisted.' },
  unknown: { label: 'failing for an unrecorded reason', hint: 'No recent run explains it.' },
}

const COMPANY_REASONS: Record<string, ReasonInfo> = {
  // live
  ok: { label: 'Scraping normally', hint: 'Active, healthy, with open jobs.' },
  no_jobs: { label: 'Scraping normally, no open jobs', hint: 'Healthy, but nothing is listed right now.' },
  degraded: { label: 'Scraping with recent failures', hint: 'One or two failed runs; it retries on its own.' },
  // pending
  unevaluated: { label: 'Waiting to be evaluated', hint: 'Found, but its careers page has not been checked yet. Evaluation runs hourly, up to a cap.' },
  timeout: { label: 'Evaluation timed out, retrying', hint: 'Put back on the evaluation queue automatically within hours.' },
  first_scrape: { label: 'Approved, waiting for first scrape', hint: 'Has a job source but has never been scraped.' },
  // stuck: evaluated, never approved
  unreadable: { label: 'Careers page found, no readable job list', hint: 'Needs a new adapter, a careers URL, or a hand-written recipe.' },
  guess: { label: 'Job board is a guess', hint: 'An ATS board that may not belong to this company. Confirm it, or reject it.' },
  empty: { label: 'Job source found, no open roles', hint: 'Re-checked automatically after a week; re-queue to look now.' },
  unsupported: { label: 'Uses an ATS we have no adapter for', hint: 'Needs a new adapter.' },
  agency: { label: 'Recruitment or staffing agency', hint: 'Its listings are for other employers.' },
  other: { label: 'Other', hint: 'See the review reason on the company.' },
  paused_by_admin: { label: 'Paused by an admin', hint: 'Not being scraped.' },
  // rejected
  no_source: { label: 'No job source found on the site', hint: 'No ATS or readable careers page.' },
  unreachable: { label: 'Site unreachable', hint: 'Domain did not respond.' },
  no_website: { label: 'Company website could not be found', hint: 'A board we could not tie to a website.' },
  no_location: { label: 'No role has a usable location', hint: 'Nothing we could place in a market.' },
  board_gone: { label: 'Job board no longer exists', hint: 'The ATS reported the board as not found.' },
}

const JOB_REASONS: Record<string, ReasonInfo> = {
  // live
  embedded: { label: 'Live and matchable', hint: 'Active, in a served market, enriched and embedded.' },
  not_embedded: { label: 'Live, not embedded yet', hint: 'Embedding only runs for countries a candidate picked, so these are not matched until someone does.' },
  // pending
  enrich_queue: { label: 'In the enrichment queue', hint: 'New or changed in the last 6 hours. Enrichment runs every 15 minutes, oldest first.' },
  fetching_description: { label: 'Waiting for its description', hint: 'The listing API omits the text, so it is fetched per job before enrichment.' },
  enrich_backlog: { label: 'Queued over 6 hours', hint: 'A backlog, not a failure: every run takes the oldest first, so it drains by itself.' },
  closing: { label: 'Missing from the listing, being checked', hint: 'Gone for under 3 days. Its page is re-checked hourly before it closes.' },
  closing_overdue: { label: 'Missing 3+ days, waiting to close', hint: 'Closes when its page is gone or it stays missing from enough scrapes. The hourly check handles 400 a run.' },
  // excluded
  out_of_region: { label: 'Outside the markets we serve', hint: 'Active, but never shown to candidates.' },
}

const ERROR_PREFIX = 'error:'

export function reasonInfo(entity: Entity, bucket: string, reason: string): ReasonInfo {
  if (entity === 'jobs' && reason.startsWith(ERROR_PREFIX)) {
    return { label: `Enrichment failed: ${reason.slice(ERROR_PREFIX.length)}`, hint: 'Not retried on its own: the job was saved as enriched with this error. Retry it from here.' }
  }
  if (entity === 'companies') {
    const scrape = /^(broken|paused)_(.+)$/.exec(reason)
    if (scrape && SCRAPE_FAILURES[scrape[2]]) {
      const failure = SCRAPE_FAILURES[scrape[2]]
      return scrape[1] === 'broken'
        ? { label: `Scraper broken: ${failure.label}`, hint: `${failure.hint} It backs off, re-detects its source and retries on its own.` }
        : { label: `Scraper paused: ${failure.label}`, hint: `${failure.hint} Paused after 10 failures in a row; it needs a person.` }
    }
    if (bucket === 'rejected' && reason === 'agency') return { label: 'Recruitment or staffing agency', hint: 'Its listings are for other employers.' }
    if (bucket === 'rejected' && reason === 'other') return { label: 'Other', hint: 'Rejected for a reason that is not one of the above.' }
  }
  const known = (entity === 'companies' ? COMPANY_REASONS : JOB_REASONS)[reason]
  return known ?? { label: reason.replace(/_/g, ' '), hint: '' }
}

function summarize(entity: Entity, bucket: Bucket, rows: PipelineRow[]): BucketSummary {
  const reasons = rows
    .filter((r) => r.entity === entity && r.bucket === bucket)
    .map((r) => ({ ...reasonInfo(entity, bucket, r.reason), reason: r.reason, n: r.n, href: pipelineHref({ entity, bucket, reason: r.reason }) }))
    .sort((a, b) => b.n - a.n)
  return { bucket, total: reasons.reduce((sum, r) => sum + r.n, 0), href: pipelineHref({ entity, bucket }), reasons }
}

export function summarizePipeline(rows: PipelineRow[], entity: Entity): EntitySummary {
  const live = summarize(entity, 'live', rows)
  const pending = summarize(entity, 'pending', rows)
  const stuck = summarize(entity, 'stuck', rows)
  const out = summarize(entity, OUT_BUCKET[entity], rows)
  return { entity, total: live.total + pending.total + stuck.total, live, pending, stuck, out }
}

export function bucketSummary(summary: EntitySummary, bucket: string): BucketSummary | null {
  return [summary.live, summary.pending, summary.stuck, summary.out].find((b) => b.bucket === bucket) ?? null
}

// ---------------------------------------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------------------------------------

export type ActionId =
  | 'approve'
  | 'reject'
  | 'requeue'
  | 'evaluate_first'
  | 'redetect'
  | 'scrape_now'
  | 'reactivate'
  | 'pause'
  | 'enrich_now'
  | 'retry_enrich'
  | 'close'
  | 'keep_open'

export interface ActionInfo {
  entity: Entity
  label: string
  /** What it does, shown as the button's tooltip. */
  hint: string
  /** Asks first, because it takes a company out of the funnel or closes jobs. */
  confirm?: boolean
}

export const ACTIONS: Record<ActionId, ActionInfo> = {
  approve: { entity: 'companies', label: 'Approve', hint: 'Make it live now and start scraping it (its source is detected first if it has none).', confirm: true },
  reject: { entity: 'companies', label: 'Reject', hint: 'Take a candidate out of the funnel. It stays on file so it is not found again.', confirm: true },
  requeue: { entity: 'companies', label: 'Re-evaluate', hint: 'Put it back on the evaluation queue (a rejected company becomes a candidate again).' },
  evaluate_first: { entity: 'companies', label: 'Evaluate next', hint: 'Move it to the front of the evaluation queue and start a run now.' },
  redetect: { entity: 'companies', label: 'Re-detect source', hint: 'Look for its job source again, from scratch.' },
  scrape_now: { entity: 'companies', label: 'Scrape now', hint: 'Move it to the front of the scrape queue and run it now.' },
  reactivate: { entity: 'companies', label: 'Reset & retry', hint: 'Clear its failures, mark it healthy and scrape it on the next run.' },
  pause: { entity: 'companies', label: 'Pause', hint: 'Stop scraping it until you reactivate it.', confirm: true },
  enrich_now: { entity: 'jobs', label: 'Enrich now', hint: 'Enrich these jobs now instead of waiting their turn in the oldest-first queue.' },
  retry_enrich: { entity: 'jobs', label: 'Retry enrichment', hint: 'Clear the error and enrich it again (now, and on the next run if that fails).' },
  close: { entity: 'jobs', label: 'Close', hint: 'Close the job so it is no longer listed.', confirm: true },
  keep_open: { entity: 'jobs', label: 'Keep open', hint: 'Mark it active again; it is closed only if it keeps going missing.' },
}

/** Actions that make sense for a reason, most useful first. The server applies each only to rows it fits. */
export function actionsFor(entity: Entity, bucket: string, reason?: string): ActionId[] {
  if (entity === 'jobs') {
    if (bucket === 'stuck') return ['retry_enrich', 'close']
    if (bucket === 'pending') return reason?.startsWith('closing') ? ['close', 'keep_open'] : reason ? ['enrich_now', 'close'] : ['enrich_now', 'close', 'keep_open']
    return ['close']
  }
  if (bucket === 'live') return ['scrape_now', 'redetect', 'pause']
  if (bucket === 'rejected') return ['requeue', 'approve']
  if (bucket === 'pending') {
    if (reason === 'unevaluated' || reason === 'timeout') return ['evaluate_first', 'reject']
    if (reason === 'first_scrape') return ['scrape_now', 'pause']
    if (reason?.startsWith('broken_')) return ['scrape_now', 'redetect', 'reactivate', 'pause']
    return ['evaluate_first', 'scrape_now', 'reject']
  }
  // stuck
  if (reason?.startsWith('paused_') || reason === 'paused_by_admin') return ['reactivate', 'redetect', 'reject']
  if (reason) return ['requeue', 'evaluate_first', 'approve', 'reject']
  return ['requeue', 'evaluate_first', 'approve', 'reactivate', 'reject']
}
