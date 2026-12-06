/**
 * Job boards from web archives, for what the daily Common Crawl pass (the three newest crawls) misses:
 *
 * - Every older Common Crawl crawl, back to the first, one crawl per run.
 * - The Wayback Machine's URL index. It goes back further than Common Crawl and isn't blocked by vendors that now turn
 *   Common Crawl's crawler away (Lever's robots.txt disallows CCBot, so recent crawls hold almost no Lever boards).
 *
 * Both are long walks resumed from `discovery_cursors`. A run reads part of the walk, then probes the new boards it
 * found the same way `runBoardDiscovery` does. When the run can't probe everything it read, the cursor stays put and the
 * next run reads the same part again: boards already tracked or recently probed are filtered out, so it only costs the read.
 */
import type { ServiceClient } from '@/lib/supabase/service'
import { httpFetch } from '../http'
import type { AtsMethod, Recipe } from '../types'
import {
  BOARD_HOSTS,
  BOARD_METHODS,
  CORE_BOARD_METHODS,
  CRAWL_ROTATION,
  ENTERPRISE_BOARD_METHODS,
  EUROPE_BOARD_METHODS,
  MORE_BOARD_METHODS,
  collectBoards,
  fetchCommonCrawlBoards,
  latestCrawls,
  runBoardDiscovery,
  type BoardRunReport,
  type Log,
} from './boards'
import { loadCursor, saveCursor } from './cursors'

const noop: Log = () => undefined
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const DAY = 86_400_000

export interface ArchiveRunOptions {
  /** Time to spend reading the archive before probing what it found. */
  readMs?: number
  /** Time to spend probing boards. */
  probeMs?: number
  concurrency?: number
  log?: Log
}

export type ArchiveRunReport = { done: true } | { position: string; boards: BoardRunReport; advanced: boolean }

// ---------------------------------------------------------------------------
// Common Crawl's older crawls
// ---------------------------------------------------------------------------

interface CrawlCursor {
  /** Crawls back from the newest. The newest `CRAWL_ROTATION` are read every day by the regular board tasks. */
  offset: number
  finishedAt?: string
}

/** One older crawl per run, every vendor. Walks to the oldest crawl once, then stops. */
export async function runCommonCrawlArchive(db: ServiceClient, options: ArchiveRunOptions = {}): Promise<ArchiveRunReport> {
  const log = options.log ?? noop
  const cursor: CrawlCursor = { offset: CRAWL_ROTATION, ...(await loadCursor<CrawlCursor>(db, 'common_crawl_archive')) }
  if (cursor.finishedAt) return { done: true }
  const [crawl] = await latestCrawls(1, cursor.offset)
  if (!crawl) {
    await saveCursor(db, 'common_crawl_archive', { ...cursor, finishedAt: new Date().toISOString() })
    log('common crawl archive: reached the oldest crawl')
    return { done: true }
  }
  log(`common crawl archive: reading ${crawl} (${cursor.offset} back from the newest)`)
  const boards = await fetchCommonCrawlBoards({ crawls: 1, crawlOffset: cursor.offset, methods: BOARD_METHODS, log })
  const report = await runBoardDiscovery(db, { boards, limit: 20_000, concurrency: options.concurrency ?? 6, maxMs: options.probeMs, log })
  const advanced = report.unstarted === 0
  if (advanced) await saveCursor(db, 'common_crawl_archive', { offset: cursor.offset + 1 })
  return { position: crawl, boards: report, advanced }
}

// ---------------------------------------------------------------------------
// The Wayback Machine
// ---------------------------------------------------------------------------

const WAYBACK_CDX = 'https://web.archive.org/cdx/search/cdx'
/** The CDX server asks for gentle use; a page is a big, slow answer (30-60s), so a few at a time is plenty. */
const WAYBACK_PARALLEL = 3
const WAYBACK_PAUSE_MS = 1_500
/** A finished walk starts again after this long; new boards appear in the index all the time. */
const WAYBACK_REWALK_DAYS = 90

/**
 * Vendors in the order the walk reads them: the ones Common Crawl covers worst first. Oracle is left out: its boards sit
 * on oraclecloud.com among thousands of pages of everything else Oracle hosts, and Common Crawl's host listing finds them.
 */
export const WAYBACK_METHODS: readonly AtsMethod[] = [
  'lever',
  ...CORE_BOARD_METHODS.filter((m) => m !== 'lever'),
  ...MORE_BOARD_METHODS,
  ...EUROPE_BOARD_METHODS,
  ...ENTERPRISE_BOARD_METHODS.filter((m) => m !== 'oracle'),
]

export interface WaybackQuery {
  method: AtsMethod
  url: string
  matchType: 'prefix' | 'domain'
}

/** A Common Crawl pattern as a Wayback query: `jobs.lever.co/*` is a prefix, `*.teamtailor.com/*` the whole domain. */
export function waybackQuery(method: AtsMethod, pattern: string): WaybackQuery {
  if (pattern.startsWith('*.')) return { method, url: pattern.slice(2).replace(/\/.*$/, ''), matchType: 'domain' }
  return { method, url: pattern.replace(/\*$/, ''), matchType: 'prefix' }
}

export function waybackQueries(methods: readonly AtsMethod[] = WAYBACK_METHODS): WaybackQuery[] {
  return methods.flatMap((method) => (BOARD_HOSTS.find((h) => h.method === method)?.patterns ?? []).map((p) => waybackQuery(method, p)))
}

/** One captured URL per line (`fl=original`). */
export function parseWaybackLines(body: string): string[] {
  return body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^https?:\/\//i.test(l))
}

async function wayback(params: Record<string, string>, attempts = 4): Promise<string> {
  const url = `${WAYBACK_CDX}?${new URLSearchParams(params)}`
  let last = ''
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await sleep(WAYBACK_PAUSE_MS)
    try {
      const res = await httpFetch(url, { allowHttpErrors: true, retries: 0, timeoutMs: 180_000 })
      if (res.status === 200) return res.body
      last = `HTTP ${res.status}`
      // Asked to slow down: wait properly before the next try.
      if (res.status === 429) await sleep(60_000)
    } catch (err) {
      last = String((err as Error).message ?? err).slice(0, 100)
    }
    if (attempt < attempts) await sleep(5_000 * 2 ** (attempt - 1))
  }
  throw new Error(`Wayback index ${params.url}: ${last}`)
}

const queryParams = (q: WaybackQuery) => ({ url: q.url, matchType: q.matchType })

async function waybackPageCount(q: WaybackQuery): Promise<number> {
  const pages = Number((await wayback({ ...queryParams(q), showNumPages: 'true' })).trim())
  if (!Number.isFinite(pages)) throw new Error(`Wayback returned no page count for ${q.url}`)
  return pages
}

async function waybackPage(q: WaybackQuery, page: number): Promise<string[]> {
  return parseWaybackLines(
    await wayback({ ...queryParams(q), page: String(page), fl: 'original', filter: 'statuscode:[23]..', collapse: 'urlkey' }),
  )
}

export interface WaybackCursor {
  /** Index into `waybackQueries()`. */
  query: number
  page: number
  /** Page count of the current query, once asked. */
  pages?: number
  finishedAt?: string
}

/**
 * Reads pages of the walk from `start` for up to `readMs`, a few at a time, and returns the boards found and where the
 * next read starts. A page that keeps failing is skipped on its third try, so one bad page can't stall the walk.
 */
export async function readWaybackBoards(
  start: WaybackCursor,
  options: { readMs: number; queries?: WaybackQuery[]; log?: Log },
): Promise<{ boards: Map<string, Recipe>; next: WaybackCursor; finished: boolean }> {
  const log = options.log ?? noop
  const queries = options.queries ?? waybackQueries()
  const boards = new Map<string, Recipe>()
  const cursor: WaybackCursor = { query: start.query, page: start.page, pages: start.pages }
  const started = Date.now()
  let failures = 0

  while (Date.now() - started < options.readMs) {
    const q = queries[cursor.query]
    if (!q) return { boards, next: cursor, finished: true }
    if (cursor.pages === undefined) {
      try {
        cursor.pages = await waybackPageCount(q)
      } catch (err) {
        log(`  wayback ${q.url}: ${String((err as Error).message).slice(0, 120)}`)
        break
      }
      log(`wayback ${q.method} ${q.url}: ${cursor.pages} pages`)
    }
    if (cursor.page >= cursor.pages) {
      cursor.query += 1
      cursor.page = 0
      cursor.pages = undefined
      continue
    }
    const batch = Array.from({ length: Math.min(WAYBACK_PARALLEL, cursor.pages - cursor.page) }, (_, i) => cursor.page + i)
    const results = await Promise.allSettled(batch.map((page) => waybackPage(q, page)))
    // Only move past pages that were read, in order, so a failed one is tried again.
    let advanced = 0
    for (const r of results) {
      if (r.status !== 'fulfilled') break
      collectBoards(r.value, boards, [q.method])
      advanced += 1
    }
    if (advanced) failures = 0
    else if (++failures >= 3) {
      log(`  wayback ${q.url} page ${cursor.page + 1}: failed three times, skipping it`)
      advanced = 1
      failures = 0
    }
    cursor.page += advanced
    if (cursor.page % 30 < advanced) log(`  wayback ${q.url}: page ${cursor.page}/${cursor.pages}, ${boards.size} boards this run`)
  }
  return { boards, next: cursor, finished: false }
}

/** Reads the next part of the Wayback walk and probes the new boards in it. Restarts a finished walk after 90 days. */
export async function runWaybackStep(db: ServiceClient, options: ArchiveRunOptions = {}): Promise<ArchiveRunReport> {
  const log = options.log ?? noop
  const saved = await loadCursor<WaybackCursor>(db, 'wayback')
  if (saved.finishedAt && Date.now() - Date.parse(saved.finishedAt) < WAYBACK_REWALK_DAYS * DAY) return { done: true }
  const start: WaybackCursor = saved.finishedAt ? { query: 0, page: 0 } : { query: saved.query ?? 0, page: saved.page ?? 0, pages: saved.pages }

  const read = await readWaybackBoards(start, { readMs: options.readMs ?? 25 * 60_000, log })
  const report = await runBoardDiscovery(db, { boards: read.boards, source: 'wayback', limit: 20_000, concurrency: options.concurrency ?? 6, maxMs: options.probeMs, log })
  const advanced = report.unstarted === 0
  if (advanced) await saveCursor(db, 'wayback', read.finished ? { ...read.next, finishedAt: new Date().toISOString() } : read.next)
  const q = waybackQueries()[start.query]
  return { position: q ? `${q.url} page ${start.page + 1}` : 'end', boards: report, advanced }
}
