import type { ErrorClass } from './errors'

export type Health = 'healthy' | 'degraded' | 'broken' | 'paused'

export const DEGRADED_AFTER = 1
export const BROKEN_AFTER = 3
export const PAUSED_AFTER = 10
export const MAX_BACKOFF_HOURS = 24 * 7

export type Outcome =
  | { kind: 'ok' }
  | { kind: 'soft'; reason: 'suspect_empty' | 'sanity_drop' }
  | { kind: 'error'; errorClass: ErrorClass }

export interface HealthState {
  health: Health
  consecutiveFailures: number
  intervalHours: number
}

export interface HealthTransition {
  health: Health
  consecutiveFailures: number
  nextScrapeInHours: number
  /** True when the recipe looks dead and source detection should run again. */
  needsRedetect: boolean
}

/** Exponential backoff in hours: 2, 4, 8, 16 … capped at a week. */
export function backoffHours(failures: number): number {
  return Math.min(MAX_BACKOFF_HOURS, 2 ** Math.max(1, failures))
}

/** Errors that mean the recipe itself is wrong, not that the site had a bad moment. */
function isRecipeError(errorClass: ErrorClass): boolean {
  return errorClass === 'config' || errorClass === 'http_4xx'
}

export function nextHealth(state: HealthState, outcome: Outcome): HealthTransition {
  if (outcome.kind === 'ok') {
    return { health: 'healthy', consecutiveFailures: 0, nextScrapeInHours: state.intervalHours, needsRedetect: false }
  }

  const failures = state.consecutiveFailures + 1
  let health: Health = failures >= BROKEN_AFTER ? 'broken' : 'degraded'
  if (outcome.kind === 'error' && isRecipeError(outcome.errorClass) && failures >= 2) health = 'broken'
  if (failures >= PAUSED_AFTER) health = 'paused'

  // A suspicious-but-successful fetch is re-checked on the normal cadence; real errors back off.
  const nextScrapeInHours =
    outcome.kind === 'soft' ? Math.min(state.intervalHours, 6) : Math.min(backoffHours(failures), MAX_BACKOFF_HOURS)

  const needsRedetect =
    health === 'broken' && (state.health !== 'broken' || failures % BROKEN_AFTER === 0)

  return { health, consecutiveFailures: failures, nextScrapeInHours, needsRedetect }
}
