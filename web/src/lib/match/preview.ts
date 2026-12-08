/**
 * Runs the matching pipeline for one candidate WITHOUT saving anything to their matches, so a change to the rules can be
 * compared with what they were shown before. Two modes:
 *   fresh   what the next run would produce: the nearest jobs they have no match for yet, through the rules and the judge.
 *   replay  the given jobs (e.g. what they were already shown) through the rules and the judge, with no shortlist cut.
 * It does read postings nobody has read yet and caches them in `job_facts` (shared, not per person); it never touches
 * `matches`, the candidate row, match progress or analytics.
 */
import { getRates } from '@/lib/currency'
import { candidateCurrency } from '@/lib/candidate/profile'
import type { ServiceClient } from '@/lib/supabase/service'
import { prepareCandidate } from './context'
import { decide, fetchJobsById, loadFeedback, loadPool, scoreShortlist, shortlistPool, type JobRow } from './match'
import type { Verdict } from './score'

export interface PreviewRow {
  jobId: string
  title: string
  company: string
  location: string | null
  verdict: Verdict
  score: number
  source: 'llm' | 'heuristic'
  /** The posting had not been read when this was judged. */
  unread?: boolean
  /** Why a job the model liked was not left strong, when that happened. */
  held?: string
}

export interface Preview {
  candidateId: string
  mode: 'fresh' | 'replay'
  pooled: number
  rows: PreviewRow[]
}

export async function previewMatches(
  db: ServiceClient,
  candidateId: string,
  options: { mode: 'fresh' } | { mode: 'replay'; jobIds: string[] },
): Promise<Preview> {
  const { data: c, error } = await db.from('candidates').select('id, parsed_profile, preferences, embedding').eq('id', candidateId).single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  const ctx = await prepareCandidate(db, c, { label: true })
  if (!ctx) return { candidateId, mode: options.mode, pooled: 0, rows: [] }
  const rates = await getRates()
  const currency = candidateCurrency(ctx.prefs)

  let pool: JobRow[]
  let similarity = new Map<string, number>()
  if (options.mode === 'fresh') {
    const loaded = await loadPool(db, { id: candidateId, embedding: c.embedding }, ctx, null)
    pool = loaded.pool
    similarity = loaded.similarity
  } else {
    pool = await fetchJobsById(db, options.jobIds)
  }
  const { candidates } = await shortlistPool(db, ctx, rates, pool, similarity, {
    haveKeys: new Set(),
    limit: options.mode === 'fresh' ? 80 : Number.POSITIVE_INFINITY,
  })
  const feedback = await loadFeedback(db, candidateId)
  const { ranked } = await scoreShortlist(ctx, candidates, rates, currency, feedback)
  // A replay is a set of jobs, not a run, so the per-run caps do not apply to it.
  const caps = options.mode === 'replay' ? { strongCap: Infinity, perCompany: Infinity } : {}
  const rows = decide(ctx, candidates, ranked, caps).map(
    (d): PreviewRow => ({
      jobId: d.job.id,
      title: d.job.title,
      company: d.job.companies?.name ?? '',
      location: d.job.location_raw,
      verdict: d.verdict,
      score: d.score,
      source: d.llm ? 'llm' : 'heuristic',
      unread: d.unread,
      held: d.held,
    }),
  )
  return { candidateId, mode: options.mode, pooled: pool.length, rows }
}
