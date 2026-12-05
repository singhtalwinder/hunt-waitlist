import type { ServiceClient } from '@/lib/supabase/service'

/**
 * A candidate that was judged "not now" stays a candidate with `evaluated_at` set, and the evaluation queue only
 * reads rows where it is null, so without this nothing ever looked at them again. Each rule says which verdicts
 * (by `review_reason`, a SQL LIKE pattern) are worth another look, and when.
 *
 * - `afterDays`: how old the verdict must be. 0 means a verdict the engine no longer produces: always re-read.
 * - `engineChangedAt`: if the engine got better at exactly this question after the verdict was made (a new ATS
 *   adapter, say), every verdict older than this is re-read too, whatever its age.
 */
export interface RequeueRule {
  like: string
  afterDays: number
  engineChangedAt?: string
}

/** The engine learned Gem, Rippling, HiBob, JazzHR, Jobvite, Zoho Recruit and Paylocity at about this time. */
const NEW_ATS_BOARDS_AT = '2026-12-05T06:00:00Z'

export const REQUEUE_RULES: readonly RequeueRule[] = [
  // A bug or an outage, not a verdict about the company.
  { like: 'Evaluation error:%', afterDays: 0.25 },
  // Old rule that rejected non-technical employers. Hunt matches every kind of job, so this is never a reason now.
  { like: 'Only %of roles look technical', afterDays: 0 },
  // Openings come and go.
  { like: 'Job source found but no open roles right now', afterDays: 7 },
  { like: 'Careers page says there are no open roles right now%', afterDays: 7 },
  // Sites change, and so does what the engine can read.
  { like: 'Careers page uses %, which has no adapter yet%', afterDays: 30, engineChangedAt: NEW_ATS_BOARDS_AT },
  { like: 'No readable job source%', afterDays: 30, engineChangedAt: NEW_ATS_BOARDS_AT },
  // A board that is there but refused us. Often temporary (a rate limit), so look again soon.
  { like: 'No readable job source: the board is linked%', afterDays: 2 },
]

/** Verdicts made before this instant are due for another look under `rule`. */
export function requeueCutoff(rule: RequeueRule, now = Date.now()): string {
  const byAge = now - rule.afterDays * 86_400_000
  const byEngine = rule.engineChangedAt ? Date.parse(rule.engineChangedAt) : Number.NEGATIVE_INFINITY
  return new Date(Math.max(byAge, byEngine)).toISOString()
}

/**
 * Most candidates put back in the queue by one call. The queue is read hourly and shares the hourly evaluation cap with
 * brand-new companies, so re-reads stay a small slice of it (at most 600 a day) and never crowd out new arrivals.
 */
export const REQUEUE_PER_RUN = 25

/**
 * Puts due candidates back in the evaluation queue and returns how many per rule. The reason is kept until the next
 * evaluation overwrites it, so the admin queue still says why a company was last rejected. At most `perRun` go back
 * in one call, oldest verdict first and in rule order, so thousands that become due at once (an engine improvement
 * makes a whole class of verdicts stale) are re-read over days instead of in one burst of model calls.
 */
export async function requeueCandidates(
  db: ServiceClient,
  rules: readonly RequeueRule[] = REQUEUE_RULES,
  now = Date.now(),
  perRun = REQUEUE_PER_RUN,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  let room = perRun
  for (const rule of rules) {
    out[rule.like] = 0
    if (room <= 0) continue
    const { data, error } = await db
      .from('companies')
      .select('id')
      .eq('status', 'candidate')
      .like('review_reason', rule.like)
      .not('evaluated_at', 'is', null)
      .lt('evaluated_at', requeueCutoff(rule, now))
      .order('evaluated_at', { ascending: true })
      .limit(room)
    if (error) throw error
    const ids = (data ?? []).map((row) => row.id)
    if (!ids.length) continue
    const { error: updateError } = await db.from('companies').update({ evaluated_at: null, evaluation_claimed_at: null }).in('id', ids)
    if (updateError) throw updateError
    out[rule.like] = ids.length
    room -= ids.length
  }
  return out
}
