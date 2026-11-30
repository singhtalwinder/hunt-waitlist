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
export function emptyReasons(prefs: Pick<Preferences, 'workplaces' | 'homeCountry' | 'relocation'>): EmptyReason[] {
  const reasons: EmptyReason[] = []
  const home = prefs.homeCountry && prefs.homeCountry !== 'OTHER' ? prefs.homeCountry : null
  // Jobs only come from the markets we cover, so someone living elsewhere has nothing "near" them.
  const outsideMarkets = !!home && !regionForCountry(home)
  const stayingPut = prefs.relocation === 'no' || prefs.relocation === 'country'

  if (outsideMarkets && stayingPut) {
    reasons.push({
      problem: `No on-site or hybrid jobs in ${countryLabel(home) ?? 'your country'} yet`,
      fix: prefs.workplaces.includes('remote') ? 'Open to moving abroad? Turn that on.' : 'Open to moving abroad, or turn on remote.',
    })
  }
  if (!prefs.workplaces.includes('remote')) {
    reasons.push({ problem: 'Remote is off', fix: 'Turning it on usually adds the most matches.' })
  }
  return reasons
}
