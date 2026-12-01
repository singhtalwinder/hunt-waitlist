import { alertSlot, timezoneFor } from '@/lib/time/local'

export interface AlertCandidate {
  id: string
  preferences: unknown
}

/**
 * Of the people who asked for alerts, those for whom it is 9am or 6pm right now where they live, with the local slot
 * key for each. People whose location we can't place are left out (counted in `unplaced`) rather than emailed at a
 * guessed hour.
 */
export function dueForAlert(candidates: AlertCandidate[], now: Date): { due: { candidateId: string; slot: string }[]; unplaced: number } {
  const due: { candidateId: string; slot: string }[] = []
  let unplaced = 0
  for (const c of candidates) {
    const zone = timezoneFor((c.preferences ?? null) as { homeCountry?: unknown; regions?: unknown } | null)
    if (!zone) {
      unplaced++
      continue
    }
    const slot = alertSlot(now, zone)
    if (slot) due.push({ candidateId: c.id, slot })
  }
  return { due, unplaced }
}
