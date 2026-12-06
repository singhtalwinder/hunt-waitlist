import { selectAll } from '@/lib/db/paginate'
import { wantedCountries } from '@/lib/engine/demand'
import { mapLimit } from '@/lib/engine/http'
import type { ServiceClient } from '@/lib/supabase/service'
import { scopeRegionsFor } from './score'

/**
 * Matching runs when jobs someone could be shown have arrived since their last run, instead of on a fixed 6-hour
 * clock. A run only scores jobs it hasn't matched before, so model spend follows the number of new jobs, not the
 * number of runs; the gap stops a busy country from re-running the same person every 15 minutes.
 */
export const NEW_JOBS_MIN_GAP_MS = 2 * 3600_000
/** Matching itself only looks a day back, so older arrivals can't change anything. */
const LOOKBACK_MS = 24 * 3600_000

export interface WaitingCandidate {
  id: string
  countries: string[]
  lastMatchedAt: number
}

/** Newest arrival time (ms) per country, for remote roles open anywhere, and per remote scope ("Remote - US"). */
export interface Arrivals {
  byCountry: ReadonlyMap<string, number>
  remoteAnywhere: number
  byScope: ReadonlyMap<string, number>
}

export function dueForNewJobs(waiting: readonly WaitingCandidate[], arrivals: Arrivals): string[] {
  return waiting
    .filter((c) => {
      const newest = Math.max(
        arrivals.remoteAnywhere,
        ...c.countries.map((x) => arrivals.byCountry.get(x) ?? 0),
        ...scopeRegionsFor(c.countries).map((s) => arrivals.byScope.get(s) ?? 0),
      )
      return newest > c.lastMatchedAt
    })
    .map((c) => c.id)
}

/**
 * Candidates with matchable jobs that arrived after their last run, and whose last run was at least the gap ago. Only
 * embedded jobs count, since a job without a vector can't be shortlisted yet. Someone with no countries, or never
 * matched, is left to the onboarding run and the scheduled backstop.
 */
export async function candidatesWithNewJobs(db: ServiceClient, now = Date.now()): Promise<string[]> {
  const rows = await selectAll<{ id: string; preferences: unknown; last_matched_at: string | null }>((from, to) =>
    db
      .from('candidates')
      .select('id, preferences, last_matched_at')
      .not('onboarding_completed_at', 'is', null)
      .lt('last_matched_at', new Date(now - NEW_JOBS_MIN_GAP_MS).toISOString())
      .order('id')
      .range(from, to),
  )
  const waiting = rows
    .map((r) => ({ id: r.id, countries: wantedCountries(r.preferences), lastMatchedAt: Date.parse(r.last_matched_at ?? '') }))
    .filter((c) => c.countries.length && Number.isFinite(c.lastMatchedAt))
  if (!waiting.length) return []

  const since = new Date(Math.max(Math.min(...waiting.map((c) => c.lastMatchedAt)), now - LOOKBACK_MS)).toISOString()
  const base = () =>
    db.from('jobs').select('first_seen_at').eq('status', 'active').eq('in_region', true).not('embedding', 'is', null).gte('first_seen_at', since)
  type Query = ReturnType<typeof base>
  const newest = async (narrow: (q: Query) => Query): Promise<number> => {
    const { data, error } = await narrow(base()).order('first_seen_at', { ascending: false }).limit(1)
    if (error) throw error
    return data?.[0] ? Date.parse(data[0].first_seen_at) : 0
  }
  const read = async (keys: string[], narrow: (key: string) => (q: Query) => Query) => {
    const settled = await mapLimit(keys, 6, (key) => newest(narrow(key)))
    return new Map(keys.map((key, i) => [key, settled[i].status === 'fulfilled' ? settled[i].value : 0]))
  }

  const countries = [...new Set(waiting.flatMap((c) => c.countries))]
  const scopes = [...new Set(waiting.flatMap((c) => scopeRegionsFor(c.countries)))]
  const [byCountry, byScope, remoteAnywhere] = await Promise.all([
    read(countries, (c) => (q) => q.contains('countries', [c])),
    read(scopes, (s) => (q) => q.eq('workplace', 'remote').eq('remote_scope', s)),
    newest((q) => q.eq('workplace', 'remote').or('remote_scope.is.null,remote_scope.eq.global')).catch(() => 0),
  ])
  return dueForNewJobs(waiting, { byCountry, remoteAnywhere, byScope })
}
