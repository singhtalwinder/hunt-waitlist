import { chunk } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { httpFetch, mapLimit } from './http'
import { normalizeUrl } from './text'
import { isAtsMethod } from './types'

/** Absent from this many complete listings and still ambiguous: close anyway. */
export const CLOSE_AFTER_MISSING = 5
/** ATS listings are authoritative, so an unlisted ATS job closes sooner even if its page lingers. */
export const ATS_CLOSE_AFTER_MISSING = 3

const CLOSED_TEXT =
  /no longer (accepting applications|available|open|active)|position has been filled|job (has )?(expired|closed)|posting (has )?(closed|expired)|this (job|role|position) (is )?(closed|unavailable)|vacancy (is )?closed|page you('|’)re looking for|job not found/i

export type Verdict = { state: 'closed'; reason: string } | { state: 'open' } | { state: 'unknown'; reason: string }

/** True when the job URL redirected to something that looks like the listing rather than a posting. */
export function redirectedToListing(jobUrl: string, finalUrl: string): boolean {
  const from = new URL(normalizeUrl(jobUrl))
  const to = new URL(normalizeUrl(finalUrl))
  if (from.href === to.href) return false
  if (to.searchParams.has('error') || /not[-_]?found|expired|closed/i.test(to.href)) return true
  const fromDepth = from.pathname.split('/').filter(Boolean).length
  const toDepth = to.pathname.split('/').filter(Boolean).length
  return toDepth < fromDepth
}

export async function verifyJobUrl(url: string): Promise<Verdict> {
  try {
    const res = await httpFetch(url, { allowHttpErrors: true, retries: 1, timeoutMs: 20_000 })
    if (res.status === 404 || res.status === 410) return { state: 'closed', reason: `http_${res.status}` }
    if (res.status >= 400) return { state: 'unknown', reason: `http_${res.status}` }
    if (redirectedToListing(url, res.url)) return { state: 'closed', reason: 'redirect_listing' }
    if (CLOSED_TEXT.test(res.body.slice(0, 200_000))) return { state: 'closed', reason: 'closed_text' }
    return { state: 'open' }
  } catch (err) {
    return { state: 'unknown', reason: (err as Error).message.slice(0, 120) }
  }
}

/** Pure decision combining the page verdict with how long the job has been missing. */
export function decideDelist(
  verdict: Verdict,
  missingCount: number,
  method: string | null,
): { close: boolean; reason: string | null } {
  if (verdict.state === 'closed') return { close: true, reason: verdict.reason }
  if (isAtsMethod(method) && missingCount >= ATS_CLOSE_AFTER_MISSING) return { close: true, reason: 'ats_unlisted' }
  if (missingCount >= CLOSE_AFTER_MISSING) return { close: true, reason: 'missing_repeatedly' }
  return { close: false, reason: null }
}

export interface VerifyStats {
  checked: number
  closed: number
  pending: number
  byReason: Record<string, number>
}

/** Postings written per statement. `close_jobs` and `touch_verified` get a long timeout, but a row costs 0.1-0.5 s depending on load (100 took 42 s). */
const WRITE_BATCH = 50

export async function verifyPendingJobs(db: ServiceClient, limit = 300): Promise<VerifyStats> {
  const { data: jobs, error } = await db
    .from('jobs')
    .select('id, url, missing_count, company_id')
    .eq('status', 'pending_delist')
    .order('verified_at', { ascending: true, nullsFirst: true })
    .limit(limit)
  if (error) throw error
  const stats: VerifyStats = { checked: 0, closed: 0, pending: 0, byReason: {} }
  if (!jobs?.length) return stats

  const companyIds = [...new Set(jobs.map((j) => j.company_id))]
  const { data: sources } = await db.from('company_sources').select('company_id, method').in('company_id', companyIds)
  const methodByCompany = new Map((sources ?? []).map((s) => [s.company_id, s.method]))

  const results = await mapLimit(jobs, 6, async (job) => {
    const verdict = await verifyJobUrl(job.url)
    return { job, decision: decideDelist(verdict, job.missing_count, methodByCompany.get(job.company_id) ?? null) }
  })

  const toClose = new Map<string, string[]>()
  const stillPending: string[] = []
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    stats.checked += 1
    const { job, decision } = r.value
    if (!decision.close || !decision.reason) {
      stats.pending += 1
      stillPending.push(job.id)
      continue
    }
    toClose.set(decision.reason, [...(toClose.get(decision.reason) ?? []), job.id])
    stats.byReason[decision.reason] = (stats.byReason[decision.reason] ?? 0) + 1
  }
  // A write costs 0.1-0.5 s a posting on this database (the vector index is updated too), so these go in small batches
  // that each finish well inside the function's timeout.
  for (const [reason, ids] of toClose) {
    for (const part of chunk(ids, WRITE_BATCH)) {
      const { data, error: closeError } = await db.rpc('close_jobs', { p_ids: part, p_reason: reason })
      if (closeError) throw closeError
      stats.closed += data ?? 0
    }
  }
  for (const part of chunk(stillPending, WRITE_BATCH)) {
    const { error: touchError } = await db.rpc('touch_verified', { p_ids: part })
    if (touchError) throw touchError
  }
  return stats
}
