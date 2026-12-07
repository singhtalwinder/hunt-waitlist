import type { ErrorClass } from './errors'

export type Health = 'healthy' | 'degraded' | 'broken' | 'paused'

export const DEGRADED_AFTER = 1
export const BROKEN_AFTER = 3
export const PAUSED_AFTER = 10
export const MAX_BACKOFF_HOURS = 24 * 7
/** How soon to try again when a shared ATS host has blocked our IP. */
export const BLOCKED_RETRY_HOURS = 3
export const MAX_BLOCKED_RETRY_HOURS = 24

export type Outcome =
  | { kind: 'ok' }
  | { kind: 'soft'; reason: 'suspect_empty' | 'sanity_drop' }
  | {
      kind: 'error'
      errorClass: ErrorClass
      /** The site asked us to wait this long (Retry-After). */
      retryAfterMs?: number
      /** Blocked at a host shared by many companies (an ATS API), so it says nothing about this company. */
      hostWide?: boolean
    }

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

/** The column default. Any other value was set by an admin and is kept as it is. */
export const DEFAULT_INTERVAL_HOURS = 24
/** Employers whose roles a candidate could be shown: new postings reach people within hours, not a day. */
export const IN_DEMAND_INTERVAL_HOURS = 6
/** Employers nobody can be matched with yet. Still read, so their roles are current when someone picks the country. */
export const QUIET_INTERVAL_HOURS = 72

/**
 * How often to scrape, from demand (`companies.in_demand`, null until computed). Rendered pages stay on the default even
 * when wanted: each one is a Chromium session on a bigger machine, where an API read is a cheap request.
 */
export function scrapeIntervalHours(stored: number, inDemand: boolean | null, rendered: boolean): number {
  if (stored !== DEFAULT_INTERVAL_HOURS || inDemand == null) return stored
  if (!inDemand) return QUIET_INTERVAL_HOURS
  return rendered ? stored : IN_DEMAND_INTERVAL_HOURS
}

/** Scrapes in a row that found a board unchanged before it is checked half as often, and before a quarter as often. */
export const QUIET_STREAK_HALF = 4
export const QUIET_STREAK_QUARTER = 12
/** The longest a board that is wanted is left between reads, however quiet it is. Others may go to `QUIET_INTERVAL_HOURS`. */
export const MAX_WANTED_QUIET_HOURS = 12

/**
 * Stretches the interval of a board that keeps coming back unchanged, and snaps back to `base` the moment it changes
 * (the streak resets). An interval an admin set by hand is left alone, as is a board with fewer than four quiet scrapes.
 * Never shorter than `base` and never longer than the cap, so a wanted board (6 h) goes to 12 h and stays there, and a
 * normal one (24 h) to 48 h, then 72 h.
 */
export function quietIntervalHours(base: number, streak: number, opts: { stored: number; inDemand: boolean | null }): number {
  if (opts.stored !== DEFAULT_INTERVAL_HOURS || streak < QUIET_STREAK_HALF) return base
  const factor = streak >= QUIET_STREAK_QUARTER ? 4 : 2
  const cap = opts.inDemand ? MAX_WANTED_QUIET_HOURS : QUIET_INTERVAL_HOURS
  return Math.max(base, Math.min(base * factor, cap))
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

  // An IP-level block on a shared ATS host is our problem, not the company's: keep its health and failure count
  // as they were, skip re-detection, and come back soon instead of backing off for days.
  if (outcome.kind === 'error' && outcome.errorClass === 'blocked' && outcome.hostWide) {
    const asked = (outcome.retryAfterMs ?? 0) / 3600_000
    return {
      health: state.health,
      consecutiveFailures: state.consecutiveFailures,
      nextScrapeInHours: Math.min(MAX_BLOCKED_RETRY_HOURS, Math.max(BLOCKED_RETRY_HOURS, asked)),
      needsRedetect: false,
    }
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
