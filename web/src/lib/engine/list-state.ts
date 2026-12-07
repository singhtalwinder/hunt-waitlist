import { sha256 } from './text'
import type { Recipe, SourceMethod } from './types'

/**
 * What the last full read of a board looked like, kept in `company_sources.config.listState`, so the next scrape can
 * tell whether anything changed without reading, parsing and diffing the whole list again:
 *
 *  - `etag`: boards that honour `If-None-Match` answer `304 Not Modified`, so the list is not even downloaded.
 *  - `hash`: for boards that don't, a hash of the response we did download. Same hash means the same jobs, so the
 *    diff against the database is skipped (the parse still ran, so this saves database work, not requests).
 *  - `streak`: how many scrapes in a row found nothing new. The scheduler stretches the interval for quiet boards.
 *
 * It never decides that a job is gone: an unchanged board only marks its stored jobs as seen. A full read is forced
 * every `MAX_SKIP_HOURS`, so a job closed by mistake, or a change the validators can't see, is picked up within days.
 */

/** Bump when a parser changes what it makes of the same response, so stored hashes stop matching. */
export const LIST_STATE_VERSION = 1

/** The longest a board goes without a full read, however many times it said "not modified". */
export const MAX_SKIP_HOURS = 72

/**
 * Boards checked to answer `304` to the `ETag` of their one-request job list (greenhouse, lever, ashby, breezy,
 * personio, teamtailor). Other vendors send no validator (workable, recruitee, gem, rippling, jobvite, jazzhr) or were
 * not checked, and fall back to the hash.
 */
export const ETAG_METHODS: ReadonlySet<SourceMethod> = new Set<SourceMethod>([
  'greenhouse',
  'lever',
  'ashby',
  'breezy',
  'personio',
  'teamtailor',
])

/**
 * Boards whose whole list is one JSON or XML response that `snapshot` holds in full (not cut short, not several pages
 * joined, not HTML with page furniture around the jobs). If the response is byte for byte the same, the jobs are.
 */
export const HASH_METHODS: ReadonlySet<SourceMethod> = new Set<SourceMethod>([
  ...ETAG_METHODS,
  'workable',
  // Not recruitee: its body differs between two identical requests, so a hash would never match.
  'pinpoint',
  'bamboohr',
  'gem',
  'rippling',
  'hibob',
  'keka',
])

export interface ListState {
  v: number
  /** Which recipe this describes; a changed slug, URL or config makes it stale. */
  key: string
  etag?: string
  hash?: string
  /** When a full read last happened. A skipped scrape does not move it. */
  fullAt: string
  /** Scrapes in a row that found the board unchanged. */
  streak: number
}

const KEY = 'listState'

/** Config as the extractors see it, without the bookkeeping this module adds. */
export function withoutListState<T extends Record<string, unknown> | null | undefined>(config: T): T {
  if (!config || !(KEY in config)) return config
  const rest = { ...config }
  delete rest[KEY]
  return rest as T
}

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)]),
    )
  }
  return value
}

export function listKey(recipe: Recipe): string {
  return sha256(JSON.stringify(stable([recipe.method, recipe.atsSlug ?? null, recipe.url ?? null, withoutListState(recipe.config ?? {})])))
}

/** The stored state if it describes this recipe and this parser version, otherwise null. */
export function readListState(config: unknown, key: string): ListState | null {
  if (!config || typeof config !== 'object') return null
  const raw = (config as Record<string, unknown>)[KEY]
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Partial<ListState>
  if (s.v !== LIST_STATE_VERSION || s.key !== key) return null
  if (typeof s.fullAt !== 'string' || !Number.isFinite(Date.parse(s.fullAt))) return null
  return {
    v: s.v,
    key: s.key,
    fullAt: s.fullAt,
    streak: typeof s.streak === 'number' && s.streak > 0 ? Math.floor(s.streak) : 0,
    ...(typeof s.etag === 'string' && s.etag ? { etag: s.etag } : {}),
    ...(typeof s.hash === 'string' && s.hash ? { hash: s.hash } : {}),
  }
}

/** True while skipping is still allowed: the last full read is recent enough. */
export function mayStillSkip(state: ListState | null, now: number): state is ListState {
  return !!state && now - Date.parse(state.fullAt) < MAX_SKIP_HOURS * 3600_000
}

/** The `ETag` to ask the server about, or undefined when the board should simply be read. */
export function etagToSend(method: SourceMethod | null, state: ListState | null, now: number): string | undefined {
  if (!method || !ETAG_METHODS.has(method) || !mayStillSkip(state, now)) return undefined
  return state.etag
}

export function bodyHash(snapshot: string): string {
  return sha256(snapshot)
}

/** The response just read is the one the last full read saw, so the diff can be skipped. */
export function bodyUnchanged(
  method: SourceMethod | null,
  state: ListState | null,
  read: { snapshot: string; complete: boolean },
  now: number,
): boolean {
  if (!method || !HASH_METHODS.has(method) || !read.complete || !read.snapshot) return false
  return mayStillSkip(state, now) && !!state.hash && state.hash === bodyHash(read.snapshot)
}

/**
 * The state to store after a scrape that went well. `skipped` is a scrape that took the shortcut (`304`, or the same
 * body): it keeps the validators and the time of the last full read, and only extends the streak. A full read stores
 * fresh validators and restarts the clock; its streak grows when nothing changed and resets when something did.
 */
export function nextListState(args: {
  key: string
  previous: ListState | null
  method: SourceMethod | null
  skipped: boolean
  /** The diff found nothing to write. */
  unchanged: boolean
  read: { snapshot: string; complete: boolean; etag?: string } | null
  now: number
}): ListState {
  const { key, previous, method, skipped, unchanged, read, now } = args
  if (skipped && previous) return { ...previous, streak: previous.streak + 1 }
  const complete = !!read?.complete
  const etag = method && ETAG_METHODS.has(method) && complete ? read?.etag : undefined
  const hash = method && HASH_METHODS.has(method) && complete && read?.snapshot ? bodyHash(read.snapshot) : undefined
  return {
    v: LIST_STATE_VERSION,
    key,
    fullAt: new Date(now).toISOString(),
    streak: unchanged ? (previous?.streak ?? 0) + 1 : 0,
    ...(etag ? { etag } : {}),
    ...(hash ? { hash } : {}),
  }
}

export function withListState(config: unknown, state: ListState): Record<string, unknown> {
  const base = config && typeof config === 'object' ? (config as Record<string, unknown>) : {}
  return { ...base, [KEY]: state }
}
