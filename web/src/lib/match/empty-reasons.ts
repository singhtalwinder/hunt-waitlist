import { countryLabel } from '@/lib/candidate/countries'
import { REGION_LABELS, REGIONS, type Preferences } from '@/lib/candidate/profile'
import { regionForCountry } from '@/lib/engine/location'

export interface EmptyReason {
  /** What is narrowing their results, in plain words. */
  problem: string
  /** What to change to widen them. */
  fix: string
}

const MARKETS = REGIONS.map((r) => REGION_LABELS[r]).join(', ').replace(/, ([^,]*)$/, ' and $1')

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
    const where = countryLabel(home) ?? 'your country'
    reasons.push({
      problem: `You'd only work in ${where}, and we list jobs in ${MARKETS}, so no on-site or hybrid role is within reach yet.`,
      fix: prefs.workplaces.includes('remote') ? `Say you'd move abroad for the right role to include on-site and hybrid jobs.` : `Say you'd move abroad for the right role, or turn on remote.`,
    })
  }
  if (!prefs.workplaces.includes('remote')) {
    reasons.push({
      problem: 'Remote roles are switched off.',
      fix: 'Turning remote on usually adds the most matches, because remote roles are open wherever you live.',
    })
  }
  return reasons
}
