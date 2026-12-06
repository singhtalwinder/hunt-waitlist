import { readPreferences } from '@/lib/candidate/profile'
import { selectAll } from '@/lib/db/paginate'
import { scopeRegionsFor } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'

/**
 * The countries onboarded candidates can be matched in, and how many want each. This is where the pipeline spends:
 * jobs elsewhere are still scraped and stored, but not embedded, labelled or read by the model, and their employers are
 * scraped less often, until someone picks the country.
 *
 * Someone who picked no country counts for their home country. Matching searches everywhere for them, but preparing every
 * job in the world for one unfinished profile is the cost this exists to avoid; they still get matches from the countries
 * others picked and from remote roles.
 */
export function demandFromPreferences(rows: ReadonlyArray<{ preferences: unknown }>): Map<string, number> {
  const out = new Map<string, number>()
  for (const row of rows) for (const c of wantedCountries(row.preferences)) out.set(c, (out.get(c) ?? 0) + 1)
  return out
}

/** One candidate's share of the demand: the countries they picked, else their home country, else none. */
export function wantedCountries(preferences: unknown): string[] {
  const prefs = readPreferences(preferences)
  const home = prefs.homeCountry && prefs.homeCountry !== 'OTHER' ? prefs.homeCountry.toUpperCase() : null
  return (prefs.workCountries.length ? prefs.workCountries : home ? [home] : []).filter((c) => /^[A-Z]{2}$/.test(c))
}

/** Null when the candidates can't be read, so each caller decides whether to do everything or nothing. */
export async function loadDemand(db: ServiceClient): Promise<Map<string, number> | null> {
  try {
    const rows = await selectAll<{ preferences: unknown }>((from, to) =>
      db.from('candidates').select('preferences').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
    )
    return demandFromPreferences(rows)
  } catch {
    return null
  }
}

export interface ReachableJob {
  countries: string[] | null
  workplace: string | null
  remote_scope: string | null
}

/** Whether someone who wants these countries could be shown the job. The same rule as the country clause of `shortlist_jobs`. */
export function jobReaches(job: ReachableJob, countries: readonly string[]): boolean {
  if ((job.countries ?? []).some((c) => countries.includes(c))) return true
  if (job.workplace !== 'remote') return false
  return !job.remote_scope || job.remote_scope === 'global' || scopeRegionsFor([...countries]).includes(job.remote_scope)
}

/** `jobReaches` as a PostgREST `or` filter on `jobs`. */
export function reachFilter(countries: readonly string[]): string {
  const list = countries.filter((c) => /^[A-Z]{2}$/.test(c))
  const scopes = scopeRegionsFor(list)
  const remote = `and(workplace.eq.remote,or(remote_scope.is.null,remote_scope.eq.global${scopes.length ? `,remote_scope.in.(${scopes.join(',')})` : ''}))`
  return list.length ? `countries.ov.{${list.join(',')}},${remote}` : remote
}
