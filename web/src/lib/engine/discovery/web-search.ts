/**
 * Job boards from a search engine's `site:` results (Brave Search API). Search engines index the live web, including
 * vendors that block archive crawlers, so this finds boards that are hiring now. It costs per request, so it only runs
 * with `BRAVE_SEARCH_API_KEY` set, and spends at most `WEB_SEARCH_DAILY_QUERIES` requests a run (default 100).
 *
 * One query returns at most 200 results, so each vendor is searched once per term (a role or a place) and the walk
 * through every vendor and term resumes from `discovery_cursors`.
 */
import type { ServiceClient } from '@/lib/supabase/service'
import { fetchJson } from '../http'
import type { Recipe } from '../types'
import { collectBoards, runBoardDiscovery, type BoardRunReport, type Log } from './boards'
import { loadCursor, saveCursor } from './cursors'

const noop: Log = () => undefined
const API = 'https://api.search.brave.com/res/v1/web/search'
const PER_PAGE = 20
/** Brave serves offsets 0 to 9 (200 results) for one query. */
const MAX_OFFSET = 9
/** Brave's base plans allow one request a second. */
const PAUSE_MS = 1_100

/** The vendor hosts to search, as `site:` takes them (a host, no path). */
export const SEARCH_SITES = [
  'jobs.lever.co',
  'jobs.ashbyhq.com',
  'job-boards.greenhouse.io',
  'boards.greenhouse.io',
  'apply.workable.com',
  'myworkdayjobs.com',
  'jobs.smartrecruiters.com',
  'bamboohr.com',
  'jobs.personio.de',
  'teamtailor.com',
  'recruitee.com',
  'pinpointhq.com',
  'breezy.hr',
  'applytojob.com',
  'ats.rippling.com',
  'jobs.gem.com',
  'careers.hibob.com',
  'jobs.jobvite.com',
  'icims.com',
  'zohorecruit.com',
]

/** Words that split one vendor's boards into different result sets: kinds of role, then places. */
export const SEARCH_TERMS = [
  'engineer', 'software', 'sales', 'marketing', 'designer', 'product manager', 'data', 'finance', 'accountant', 'operations',
  'customer success', 'support', 'recruiter', 'nurse', 'healthcare', 'teacher', 'warehouse', 'driver', 'technician', 'manufacturing',
  'construction', 'legal', 'hospitality', 'restaurant', 'retail', 'logistics', 'research', 'intern', 'analyst', 'consultant',
  'New York', 'San Francisco', 'Los Angeles', 'Chicago', 'Austin', 'Boston', 'Seattle', 'Denver', 'Atlanta', 'Miami',
  'Toronto', 'Vancouver', 'London', 'Manchester', 'Dublin', 'Berlin', 'Munich', 'Paris', 'Amsterdam', 'Stockholm',
  'Copenhagen', 'Madrid', 'Barcelona', 'Milan', 'Warsaw', 'Zurich', 'Sydney', 'Melbourne', 'Singapore', 'Hong Kong',
  'Tokyo', 'Bangalore', 'Dubai', 'Tel Aviv', 'São Paulo', 'Mexico City', 'remote',
]

export interface WebSearchCursor {
  /** Index into sites × terms, site-major. */
  item: number
  offset: number
  /** Walks completed; the walk starts again after the last item. */
  pass?: number
}

export function searchQuery(item: number): string {
  const site = SEARCH_SITES[Math.floor(item / SEARCH_TERMS.length) % SEARCH_SITES.length]
  const term = SEARCH_TERMS[item % SEARCH_TERMS.length]
  return `site:${site} ${term.includes(' ') ? `"${term}"` : term}`
}

interface BraveResponse {
  web?: { results?: { url?: unknown }[] }
  query?: { more_results_available?: unknown }
}

export function parseBraveResults(data: unknown): { urls: string[]; more: boolean } {
  const body = (data ?? {}) as BraveResponse
  const urls = (body.web?.results ?? []).flatMap((r) => (typeof r.url === 'string' ? [r.url] : []))
  return { urls, more: body.query?.more_results_available === true }
}

export function webSearchConfigured(): boolean {
  return !!process.env.BRAVE_SEARCH_API_KEY
}

function dailyQueries(): number {
  const n = Number(process.env.WEB_SEARCH_DAILY_QUERIES)
  return Number.isFinite(n) && n >= 0 ? n : 100
}

/** Spends up to `budget` requests from the saved position and returns the boards in the results. */
export async function readSearchBoards(start: WebSearchCursor, budget: number, log: Log = noop): Promise<{ boards: Map<string, Recipe>; next: WebSearchCursor; requests: number }> {
  const key = process.env.BRAVE_SEARCH_API_KEY
  if (!key) throw new Error('BRAVE_SEARCH_API_KEY is not set')
  const total = SEARCH_SITES.length * SEARCH_TERMS.length
  const boards = new Map<string, Recipe>()
  const cursor = { ...start }
  let requests = 0
  while (requests < budget) {
    const q = searchQuery(cursor.item)
    let page: ReturnType<typeof parseBraveResults>
    try {
      const params = new URLSearchParams({ q, count: String(PER_PAGE), offset: String(cursor.offset) })
      page = parseBraveResults((await fetchJson(`${API}?${params}`, { retries: 1, timeoutMs: 20_000, headers: { 'X-Subscription-Token': key } })).data)
    } catch (err) {
      // Out of quota or a bad moment: keep the position and try again next run.
      log(`web search "${q}": ${String((err as Error).message).slice(0, 120)}`)
      break
    }
    requests += 1
    collectBoards(page.urls, boards)
    if (page.more && cursor.offset < MAX_OFFSET && page.urls.length) cursor.offset += 1
    else {
      cursor.item += 1
      cursor.offset = 0
      if (cursor.item >= total) {
        cursor.item = 0
        cursor.pass = (cursor.pass ?? 0) + 1
      }
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS))
  }
  return { boards, next: cursor, requests }
}

export type WebSearchReport = { skipped: string } | { requests: number; position: string; boards: BoardRunReport }

export async function runWebSearch(db: ServiceClient, options: { probeMs?: number; concurrency?: number; log?: Log } = {}): Promise<WebSearchReport> {
  const log = options.log ?? noop
  if (!webSearchConfigured()) return { skipped: 'BRAVE_SEARCH_API_KEY is not set' }
  const saved = await loadCursor<WebSearchCursor>(db, 'web_search')
  const start: WebSearchCursor = { item: saved.item ?? 0, offset: saved.offset ?? 0, pass: saved.pass }
  const read = await readSearchBoards(start, dailyQueries(), log)
  // The results are paid for, so the position moves on once they are read; boards a run can't probe are found again on a later pass.
  await saveCursor(db, 'web_search', read.next)
  log(`web search: ${read.requests} requests, ${read.boards.size} boards`)
  const boards = await runBoardDiscovery(db, { boards: read.boards, source: 'web_search', limit: 20_000, concurrency: options.concurrency ?? 6, maxMs: options.probeMs, log })
  return { requests: read.requests, position: searchQuery(start.item), boards }
}
