import { countryLabel } from '@/lib/candidate/countries'
import { type Preferences } from '@/lib/candidate/profile'
import { regionForCountry } from '@/lib/engine/location'

export interface EmptyReason {
  /** What is narrowing their results: a short label. */
  problem: string
  /** What to change to widen them: one short line. */
  fix: string
}

/**
 * Why a person with no matches has none, from their own answers. Only reasons that are actually in play are
 * returned, so an empty list means nothing obvious is narrowing things and the generic message is right.
 */
export function emptyReasons(prefs: Pick<Preferences, 'workplaces' | 'workCountries'>): EmptyReason[] {
  const reasons: EmptyReason[] = []
  // Jobs only come from the markets we cover, so a country outside them has no on-site or hybrid jobs yet.
  const uncovered = prefs.workCountries.filter((c) => !regionForCountry(c))
  if (prefs.workCountries.length && uncovered.length === prefs.workCountries.length) {
    const names = uncovered.map((c) => countryLabel(c) ?? c)
    reasons.push({
      problem: `No jobs in ${names.length > 2 ? 'those countries' : names.join(' or ')} yet`,
      fix: 'Add a country we cover, like the US, UK or a European one.',
    })
  }
  if (!prefs.workplaces.includes('remote')) {
    reasons.push({ problem: 'Remote is off', fix: 'Turning it on usually adds the most matches.' })
  }
  return reasons
}
