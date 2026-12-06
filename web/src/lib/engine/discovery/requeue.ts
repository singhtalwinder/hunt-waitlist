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

/**
 * The engine learned Gem, Rippling, HiBob, JazzHR, Jobvite, Zoho Recruit and Paylocity on 12-05, and on 12-06 Keka, SuccessFactors,
 * and to read a careers list whose job titles aren't English (the generic reader used to need an English role word).
 */
const NEW_ATS_BOARDS_AT = '2026-12-06T14:30:00Z'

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

/**
 * When listed companies started getting the browser, a model and the AI-guided agent whatever their region. A listed
 * company judged before then was read with plain HTTP, which is what fails on the bot walls and custom careers sites of
 * large employers.
 */
export const LISTED_REREAD_AT = '2026-12-06T12:00:00Z'

/** Verdicts a heavier read can overturn. "No open roles" and "agency" are about the company, not about what we could read. */
export const LISTED_REREAD_REASONS = [
  'Site unreachable%',
  'No job source found on the site%',
  'No readable job source%',
  'Source is a guess%',
  'None of the % roles has a usable location%',
] as const

/** Listed companies put back per call. They cost a browser and a model each, so they go back a few at a time. */
export const LISTED_REQUEUE_PER_RUN = 10

/**
 * Puts listed companies whose verdict was made before they got the heavier read back in the evaluation queue, a few per
 * call. Unlike `requeueCandidates`, rejected companies come back too: "site unreachable" is a rejection, and for a listed
 * company it is more often a bot wall than a dead site. Each is re-read once; the new verdict is dated after the cutoff.
 */
export async function requeueListed(db: ServiceClient, perRun = LISTED_REQUEUE_PER_RUN): Promise<number> {
  const { data, error } = await db
    .from('companies')
    .select('id')
    .eq('listed', true)
    .in('status', ['candidate', 'rejected'])
    .not('evaluated_at', 'is', null)
    .lt('evaluated_at', LISTED_REREAD_AT)
    // In a filter string PostgREST's wildcard is `*`, not `%`.
    .or(LISTED_REREAD_REASONS.map((reason) => `review_reason.like.${reason.replace(/%/g, '*')}`).join(','))
    .order('evaluated_at', { ascending: true })
    .limit(perRun)
  if (error) throw error
  const ids = (data ?? []).map((row) => row.id)
  if (!ids.length) return 0
  const { error: updateError } = await db.from('companies').update({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null }).in('id', ids)
  if (updateError) throw updateError
  return ids.length
}

/**
 * Countries whose employers often sit behind a bot wall or a careers site only a heavier read opens, and where the
 * pipeline has few companies to begin with: East, Southeast and South Asia.
 */
export const ASIA_REREAD_COUNTRIES = ['HK', 'MO', 'CN', 'TW', 'JP', 'KR', 'SG', 'MY', 'TH', 'VN', 'ID', 'PH', 'IN', 'BD', 'LK', 'PK'] as const

/** Asian companies re-read per call. Smaller than the pool, so a few hundred stale verdicts clear over days, not in one burst of model calls. */
export const ASIA_REQUEUE_PER_RUN = 15

/**
 * Puts Asian employers (and curated seeds outside the US, UK and Europe, whose country is often still unknown) whose
 * verdict was made before the heavier read back in the evaluation queue. `requeueListed` only covers companies a stock
 * exchange lists; Cathay Pacific, AIA, HKEX and most Hong Kong and China employers were seeded or found by link, so they
 * stayed "site unreachable" for good. Same verdicts, same cutoff, rejected companies come back too.
 */
export async function requeueAsia(db: ServiceClient, perRun = ASIA_REQUEUE_PER_RUN): Promise<number> {
  const countries = ASIA_REREAD_COUNTRIES.join(',')
  const { data, error } = await db
    .from('companies')
    .select('id')
    .in('status', ['candidate', 'rejected'])
    .not('evaluated_at', 'is', null)
    .lt('evaluated_at', LISTED_REREAD_AT)
    .or(LISTED_REREAD_REASONS.map((reason) => `review_reason.like.${reason.replace(/%/g, '*')}`).join(','))
    .or(`country.in.(${countries}),hq_country.in.(${countries}),and(discovered_from.eq.industry_seeds,region.eq.other)`)
    .order('evaluated_at', { ascending: true })
    .limit(perRun)
  if (error) throw error
  const ids = (data ?? []).map((row) => row.id)
  if (!ids.length) return 0
  const { error: updateError } = await db.from('companies').update({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null }).in('id', ids)
  if (updateError) throw updateError
  return ids.length
}
