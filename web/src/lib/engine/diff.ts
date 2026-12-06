import type { Insert } from '@/lib/db/types'
import { dateChange } from './history'
import { normalizeEmploymentType } from './normalize'
import { normalizeUrl, sha256 } from './text'
import type { ExtractedJob } from './types'

/** Below this many previously-active jobs, a large drop is too noisy to call a sanity failure. */
export const SANITY_MIN_BASELINE = 10
export const SANITY_DROP_RATIO = 0.5

export interface ExistingJob {
  id: string
  external_id: string | null
  url: string
  content_hash: string | null
  status: string
  posted_at?: string | null
  // Carried so a scrape can say what changed or came back, without a second read. All optional.
  title?: string
  location_raw?: string | null
  workplace?: string
  employment_type?: string | null
  salary_min?: number | null
  salary_max?: number | null
  salary_currency?: string | null
  closed_at?: string | null
  close_reason?: string | null
}

export type DiffStatus = 'success' | 'unchanged' | 'suspect_empty' | 'sanity_drop'

export interface DiffInput {
  existing: ExistingJob[]
  incoming: ExtractedJob[]
  /** False when the extractor could not guarantee the full list (pagination cap, render truncation). */
  complete: boolean
  /** ATS APIs are authoritative: an empty board really is empty. Scraped pages are not. */
  authoritative: boolean
  /** Largest recent healthy job count, used as the baseline for drop detection. */
  lastGoodCount: number | null
  /** Set once a drop has been seen consistently across runs, so it is accepted as real. */
  acceptDrop?: boolean
  /** The source gives absolute posting dates, so a later date on the same job is an employer re-listing. */
  trackDates?: boolean
}

export interface DiffPlan {
  status: DiffStatus
  /** Why missing jobs were not struck, when they weren't. */
  guard: 'empty' | 'drop' | 'partial' | null
  inserts: ExtractedJob[]
  updates: { id: string; job: ExtractedJob }[]
  seenIds: string[]
  missingIds: string[]
  /** Closed jobs that reappeared (they are reopened by `mark_jobs_seen`). */
  reopenedIds: string[]
  /** Jobs the employer re-dated later; `posted_at` is overwritten and the old date is logged. */
  dateChanges: { id: string; from: string; to: string }[]
}

export function jobContentHash(job: ExtractedJob): string {
  return sha256(
    [
      job.title,
      job.location,
      job.department,
      job.description,
      job.applyUrl,
      job.employmentType,
      job.salaryMin,
      job.salaryMax,
      job.salaryCurrency,
      job.workplace,
      job.countryCodes.join(','),
    ]
      .map((v) => (v === null || v === undefined ? '' : String(v)))
      .join('\u241f'),
  )
}

/**
 * Decides what a scrape result means for the stored jobs. Pure, so the delist guard is unit-tested:
 * - empty result with active jobs on record → suspect_empty, touch nothing
 * - drop of more than half versus baseline → sanity_drop, upsert what we saw but strike nothing
 * - partial list → upsert what we saw but strike nothing
 * - otherwise unseen active jobs get a strike (two strikes queue verify-delist, handled in SQL)
 */
export function planDiff(input: DiffInput): DiffPlan {
  const { existing, incoming, complete, authoritative, lastGoodCount } = input
  const live = existing.filter((j) => j.status !== 'closed')
  const plan: DiffPlan = {
    status: 'success',
    guard: null,
    inserts: [],
    updates: [],
    seenIds: [],
    missingIds: [],
    reopenedIds: [],
    dateChanges: [],
  }

  if (incoming.length === 0) {
    if (live.length > 0 || !authoritative) {
      plan.status = 'suspect_empty'
      plan.guard = 'empty'
      return plan
    }
    plan.status = 'unchanged'
    return plan
  }

  const byExternalId = new Map<string, ExistingJob>()
  const byUrl = new Map<string, ExistingJob>()
  for (const job of existing) {
    if (job.external_id) byExternalId.set(job.external_id, job)
    byUrl.set(normalizeUrl(job.url), job)
  }

  const seen = new Set<string>()
  for (const job of incoming) {
    const match = (job.externalId && byExternalId.get(job.externalId)) || byUrl.get(normalizeUrl(job.url))
    if (!match) {
      plan.inserts.push(job)
      continue
    }
    if (seen.has(match.id)) continue
    seen.add(match.id)
    plan.seenIds.push(match.id)
    if (match.status === 'closed') plan.reopenedIds.push(match.id)
    if (input.trackDates) {
      const moved = dateChange(match.posted_at, job.postedAt)
      if (moved) plan.dateChanges.push({ id: match.id, ...moved })
    }
    if (match.content_hash !== jobContentHash(job) || normalizeUrl(match.url) !== normalizeUrl(job.url)) {
      plan.updates.push({ id: match.id, job })
    }
  }

  const unseen = live.filter((j) => !seen.has(j.id)).map((j) => j.id)
  const baseline = Math.max(lastGoodCount ?? 0, live.length)

  if (!input.acceptDrop && baseline >= SANITY_MIN_BASELINE && incoming.length < baseline * SANITY_DROP_RATIO) {
    plan.status = 'sanity_drop'
    plan.guard = 'drop'
  } else if (!complete) {
    plan.guard = 'partial'
  } else {
    plan.missingIds = unseen
  }

  const reopened = existing.some((j) => j.status !== 'active' && seen.has(j.id))
  if (
    plan.status === 'success' &&
    plan.inserts.length === 0 &&
    plan.updates.length === 0 &&
    plan.missingIds.length === 0 &&
    plan.dateChanges.length === 0 &&
    !reopened
  ) {
    plan.status = 'unchanged'
  }
  return plan
}

/** Columns written from an extracted job. Enrichment fields are reset so changed jobs get re-enriched. */
export function jobRow(companyId: string, job: ExtractedJob): Insert<'jobs'> {
  return {
    company_id: companyId,
    external_id: job.externalId,
    url: job.url,
    apply_url: job.applyUrl,
    title: job.title,
    description: job.description,
    content_hash: jobContentHash(job),
    department: job.department,
    location_raw: job.location,
    countries: job.countryCodes,
    workplace: job.workplace,
    employment_type: normalizeEmploymentType(job.employmentType),
    salary_min: job.salaryMin,
    salary_max: job.salaryMax,
    salary_currency: job.salaryCurrency?.toUpperCase() ?? null,
    posted_at: job.postedAt,
    enriched_at: null,
    enrich_error: null,
  }
}

/** Order-independent fingerprint of a result set, for cheap "did anything change" checks. */
export function resultHash(jobs: ExtractedJob[]): string {
  return sha256(
    jobs
      .map((j) => `${j.externalId ?? normalizeUrl(j.url)}:${jobContentHash(j)}`)
      .sort()
      .join('\n'),
  )
}
