import * as Sentry from '@sentry/node'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { Insert } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { roleFamilyFromTitle } from './classify'
import type { DiffPlan, ExistingJob } from './diff'
import { normalizeEmploymentType } from './normalize'
import { normalizeUrl, sha256 } from './text'
import { isAtsMethod, type ExtractedJob } from './types'
import { isFreshJob, jobKey } from './validate'

/**
 * Job history: what the scrape used to overwrite or discard. Everything here is "record what we saw", never a claim
 * about why. A job that is taken down may have been filled, cancelled, paused or forgotten, and Hunt cannot tell.
 *
 * The pure functions are unit tested. The writers at the bottom are best effort: a failure is reported and swallowed,
 * because losing a history row must never fail the scrape that found the jobs.
 */

/** An employer date has to move later by more than this to count as a re-listing (a day absorbs timezone jitter). */
export const MIN_REDATE_MS = 864e5
/** Most past-the-cap postings stored for one company in one run, so a huge archive cannot dominate a scrape. */
export const MAX_LONG_LISTED_NEW_PER_RUN = 2000

/** Hunt's own age rule closes jobs with a reason like 'older_than_56_days'. It is not the employer taking the job down. */
export function isAgeRuleReason(reason: string | null | undefined): boolean {
  return !!reason && reason.startsWith('older_than_')
}

/**
 * Whether a source gives real, absolute posting dates, so a later date on the same job means the employer re-listed it.
 * Workday only says "Posted 30+ Days Ago", which the extractor turns into "now minus 30 days" on every scrape, and
 * scraped or model-read sources are not reliable, so none of those are tracked.
 */
export function tracksPostingDates(method: string | null | undefined): boolean {
  return isAtsMethod(method) && method !== 'workday'
}

/** The employer's date moved later by more than a day. Earlier moves are corrections and are ignored. */
export function dateChange(stored: string | null | undefined, incoming: string | null | undefined): { from: string; to: string } | null {
  if (!stored || !incoming) return null
  const a = new Date(stored).getTime()
  const b = new Date(incoming).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  return b - a > MIN_REDATE_MS ? { from: new Date(a).toISOString(), to: new Date(b).toISOString() } : null
}

export type StoredFields = Pick<ExistingJob, 'title' | 'location_raw' | 'workplace' | 'employment_type' | 'salary_min' | 'salary_max' | 'salary_currency'>
export type FieldChanges = Record<string, { from: unknown; to: unknown }>

/**
 * What changed on a job whose content hash already changed. Enrichment later rewrites workplace, pay (from the
 * description when the board gives none) and location (when missing), so the stored value is not always what the board
 * said. To avoid logging that as an edit, a field is compared only when the board now states it. Title is always
 * compared. Description-only edits are not logged: some boards embed changing text, which would flood the table.
 */
export function fieldChanges(stored: Partial<StoredFields>, job: ExtractedJob): FieldChanges | null {
  const out: FieldChanges = {}
  if (stored.title !== undefined && stored.title !== job.title) out.title = { from: stored.title, to: job.title }
  if (job.location && stored.location_raw !== undefined && stored.location_raw !== job.location) {
    out.location = { from: stored.location_raw, to: job.location }
  }
  if (job.workplace !== 'unknown' && stored.workplace && stored.workplace !== 'unknown' && stored.workplace !== job.workplace) {
    out.workplace = { from: stored.workplace, to: job.workplace }
  }
  const type = normalizeEmploymentType(job.employmentType)
  if (type && stored.employment_type && stored.employment_type !== type) out.employment_type = { from: stored.employment_type, to: type }
  if (job.salaryMin !== null || job.salaryMax !== null) {
    const currency = job.salaryCurrency?.toUpperCase() ?? null
    if (stored.salary_min !== job.salaryMin || stored.salary_max !== job.salaryMax) {
      out.salary = {
        from: { min: stored.salary_min ?? null, max: stored.salary_max ?? null, currency: stored.salary_currency ?? null },
        to: { min: job.salaryMin, max: job.salaryMax, currency },
      }
    }
  }
  return Object.keys(out).length ? out : null
}

/**
 * Stored jobs that the age rule should close: not closed, dated past the cap, and not present in this run's fresh
 * postings. A job the employer re-dated inside the window is present and fresh, so it is left alone (it used to be
 * closed and reopened in the same scrape, which would now be logged as a false take-down).
 */
export function staleJobIds(existing: ExistingJob[], fresh: ExtractedJob[], now: number): string[] {
  const ids = new Set<string>()
  const urls = new Set<string>()
  for (const j of fresh) {
    if (j.externalId) ids.add(j.externalId)
    urls.add(normalizeUrl(j.url))
  }
  return existing
    .filter((j) => j.status !== 'closed' && !isFreshJob(j.posted_at, now))
    .filter((j) => !((j.external_id && ids.has(j.external_id)) || urls.has(normalizeUrl(j.url))))
    .map((j) => j.id)
}

// --- Lineage ----------------------------------------------------------------------------------------------------

function norm(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[[(].*?[\])]/g, ' ') // "(m/f/d)", "(Remote)", "[Req 1234]"
    .replace(/\b(?:requisition|req|job|ref|id)\s*[#:.-]?\s*[a-z]*\d[\w-]*/g, ' ')
    .replace(/#\s*\w+/g, ' ')
    .replace(/\b\d{5,}\b/g, ' ') // requisition numbers; short digits such as "Engineer 2" stay
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/**
 * Links postings of the same role: same company, normalised title and normalised location. Two listings with the same
 * key that overlap in time are several openings; with a gap between them they are a re-listing. That distinction is
 * made when the history is read, not stored.
 */
export function lineageKey(companyId: string, title: string, location: string | null | undefined): string {
  return sha256(`${companyId}|${norm(title)}|${norm(location ?? '').slice(0, 80)}`).slice(0, 32)
}

// --- Events -----------------------------------------------------------------------------------------------------

type EventRow = Insert<'job_events'>

/** The events a scrape's plan implies: re-opened jobs, edits to tracked fields, and employer re-dates. */
export function buildScrapeEvents(companyId: string, plan: DiffPlan, existing: ExistingJob[], method: string | null, now = Date.now()): EventRow[] {
  const byId = new Map(existing.map((j) => [j.id, j]))
  const rows: EventRow[] = []

  for (const id of plan.reopenedIds) {
    const job = byId.get(id)
    // Hunt's own age rule closing it earlier (the cap has changed over time) is not the employer pulling and re-listing it.
    if (!job || isAgeRuleReason(job.close_reason)) continue
    const closedAt = job.closed_at ? new Date(job.closed_at).getTime() : null
    rows.push({
      job_id: id,
      company_id: companyId,
      event: 'reopened',
      reason: job.close_reason ?? null,
      detail: {
        closed_at: job.closed_at ?? null,
        close_reason: job.close_reason ?? null,
        days_closed: closedAt && Number.isFinite(closedAt) ? Math.round(((now - closedAt) / 864e5) * 10) / 10 : null,
      },
    })
  }

  for (const { id, job } of plan.updates) {
    const stored = byId.get(id)
    if (!stored) continue
    const changes = fieldChanges(stored, job)
    if (changes) rows.push({ job_id: id, company_id: companyId, event: 'changed', detail: JSON.parse(JSON.stringify(changes)) })
  }

  for (const d of plan.dateChanges) {
    rows.push({ job_id: d.id, company_id: companyId, event: 'date_changed', detail: { from: d.from, to: d.to, method } })
  }
  return rows
}

// --- Long-listed postings ---------------------------------------------------------------------------------------

/** Postings with a real date older than the age cap: the ones the engine does not store in `jobs`. */
export function agedJobs(valid: ExtractedJob[], now: number): ExtractedJob[] {
  return valid.filter((j) => {
    if (!j.postedAt || !Number.isFinite(new Date(j.postedAt).getTime())) return false
    return !isFreshJob(j.postedAt, now)
  })
}

export interface LongListedPlan {
  insert: ExtractedJob[]
  touchIds: string[]
  strikeIds: string[]
}

/**
 * What this run means for the stored long-listed rows. Seen ones are touched (which also clears an earlier end). Ones
 * not seen get a strike only when the source is authoritative and the list was complete, and two strikes end them,
 * the same caution the job delist guard uses. New ones are inserted, capped per run.
 */
export function planLongListed(
  existing: { id: string; job_key: string; ended_at: string | null }[],
  aged: ExtractedJob[],
  opts: { authoritative: boolean; complete: boolean; max?: number },
): LongListedPlan {
  const byKey = new Map(existing.map((r) => [r.job_key, r]))
  const seen = new Set<string>()
  const insert: ExtractedJob[] = []
  const touchIds: string[] = []
  const max = opts.max ?? MAX_LONG_LISTED_NEW_PER_RUN
  for (const job of aged) {
    const key = jobKey(job)
    if (seen.has(key)) continue
    seen.add(key)
    const row = byKey.get(key)
    if (row) touchIds.push(row.id)
    else if (insert.length < max) insert.push(job)
  }
  const strikeIds =
    opts.authoritative && opts.complete ? existing.filter((r) => r.ended_at === null && !seen.has(r.job_key)).map((r) => r.id) : []
  return { insert, touchIds, strikeIds }
}

export function longListedRow(companyId: string, job: ExtractedJob): Insert<'long_listed'> {
  return {
    company_id: companyId,
    job_key: jobKey(job),
    url: job.url,
    title: job.title,
    location_raw: job.location,
    countries: job.countryCodes,
    workplace: job.workplace,
    role_family: roleFamilyFromTitle(job.title),
    lineage_key: lineageKey(companyId, job.title, job.location),
    posted_at: new Date(job.postedAt as string).toISOString(),
  }
}

// --- Writers (best effort) ---------------------------------------------------------------------------------------

async function safely(label: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
  } catch (err) {
    console.error(`job history: ${label} failed`, err instanceof Error ? err.message : err)
    Sentry.captureException(err, { tags: { area: 'job-history', step: label } })
  }
}

export async function recordJobEvents(db: ServiceClient, rows: EventRow[]): Promise<void> {
  if (!rows.length) return
  await safely('events', async () => {
    for (const part of chunk(rows, 500)) {
      const { error } = await db.from('job_events').insert(part)
      if (error) throw error
    }
  })
}

export async function recordLineage(db: ServiceClient, rows: { job_id: string; lineage_key: string }[]): Promise<void> {
  if (!rows.length) return
  await safely('lineage', async () => {
    for (const part of chunk(rows, 500)) {
      const { error } = await db.from('job_lineage').upsert(part, { onConflict: 'job_id', ignoreDuplicates: true })
      if (error) throw error
    }
  })
}

export async function syncLongListed(
  db: ServiceClient,
  companyId: string,
  aged: ExtractedJob[],
  opts: { authoritative: boolean; complete: boolean },
): Promise<void> {
  await safely('long-listed', async () => {
    const existing = await selectAll<{ id: string; job_key: string; ended_at: string | null }>((from, to) =>
      db.from('long_listed').select('id, job_key, ended_at').eq('company_id', companyId).order('id').range(from, to),
    )
    if (!existing.length && !aged.length) return
    const plan = planLongListed(existing, aged, opts)
    for (const part of chunk(plan.insert.map((j) => longListedRow(companyId, j)), 500)) {
      const { error } = await db.from('long_listed').upsert(part, { onConflict: 'company_id,job_key', ignoreDuplicates: true })
      if (error) throw error
    }
    for (const part of chunk(plan.touchIds, 1000)) {
      const { error } = await db.rpc('touch_long_listed', { p_ids: part })
      if (error) throw error
    }
    for (const part of chunk(plan.strikeIds, 1000)) {
      const { error } = await db.rpc('strike_long_listed', { p_ids: part })
      if (error) throw error
    }
  })
}
