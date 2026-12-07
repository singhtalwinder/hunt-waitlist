/**
 * Every employer hiring on Workable, from Workable's own job search (jobs.workable.com), which lists the live jobs of
 * all its customers with each company's name and website. Workable has far more customers than any URL index has seen.
 *
 * The search doesn't say which `apply.workable.com/{slug}` board a company is, so the slug is guessed from the name and
 * website and proven by reading that board: the board's own name has to be the company's. A proven board is activated
 * directly, with the website the search gave. A company whose board can't be guessed is added as a candidate, and the
 * normal evaluation finds its job source from its site.
 */
import { chunk } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { addCandidates, knownBoardKeys } from '../discover'
import { fetchJson } from '../http'
import { fetchWorkable } from '../ats/workable'
import { NOISE_DOMAINS } from '../extract/html'
import { parseLocation } from '../location'
import { rootDomain } from '../text'
import type { ExtractResult, Recipe } from '../types'
import { activateBoard, nameFromSnapshot, type BoardRunReport, type Log } from './boards'
import { loadCursor, saveCursor } from './cursors'
import { boardKey } from './sources'

const noop: Log = () => undefined
const SEARCH_URL = 'https://jobs.workable.com/api/v1/jobs'
/** The search is Workable's public site, not its throttled widget API; one page a second is polite. */
const SEARCH_PAUSE_MS = 1_000
const DAY = 86_400_000
/** A finished walk starts again after this long: companies start hiring on Workable every day. */
const REWALK_DAYS = 14

export interface WorkableSearchCompany {
  /** Workable's id for the account. */
  id: string
  name: string
  domain: string | null
  /** Where its listed jobs are, for the region of a company added as a candidate. */
  locations: string[]
}

interface SearchJob {
  location?: { city?: string; subregion?: string; countryName?: string } | null
  company?: { id?: unknown; title?: unknown; website?: unknown } | null
}

/** One page of search results, as one entry per company. */
export function parseWorkableSearch(data: unknown): { companies: WorkableSearchCompany[]; next: string | null } {
  const body = (data ?? {}) as { jobs?: unknown; nextPageToken?: unknown }
  const byId = new Map<string, WorkableSearchCompany>()
  for (const job of Array.isArray(body.jobs) ? (body.jobs as SearchJob[]) : []) {
    const c = job.company
    const id = typeof c?.id === 'string' ? c.id : null
    const name = typeof c?.title === 'string' ? c.title.trim() : ''
    if (!id || !name) continue
    const website = typeof c?.website === 'string' && c.website.trim() ? c.website.trim() : null
    const domain = website ? rootDomain(/^https?:\/\//i.test(website) ? website : `https://${website}`) : null
    const entry = byId.get(id) ?? { id, name, domain: domain && !NOISE_DOMAINS.test(domain) ? domain : null, locations: [] }
    const where = [job.location?.city, job.location?.subregion, job.location?.countryName].filter(Boolean).join(', ')
    if (where) entry.locations.push(where)
    byId.set(id, entry)
  }
  return { companies: [...byId.values()], next: typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : null }
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const compact = (s: string) => fold(s).replace(/[^a-z0-9]/g, '')

/** Board slugs the company plausibly has, most likely first: `Pact Coffee` → pactcoffee, pact-coffee; then its domain's name. */
export function workableSlugGuesses(name: string, domain: string | null): string[] {
  const dashed = fold(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const label = domain ? domain.split('.')[0] : ''
  return [...new Set([compact(name), dashed, label])].filter((s) => s.length >= 2 && s.length <= 60)
}

/** A board belongs to the company when its name is the company's name, ignoring case, accents and punctuation. */
export function sameCompanyName(a: string, b: string): boolean {
  const x = compact(a)
  return x.length >= 2 && x === compact(b)
}

/** The company's board, read once and proven by its name, or null when no guess is its board. */
async function findBoard(company: WorkableSearchCompany): Promise<{ recipe: Recipe; extracted: ExtractResult } | null> {
  for (const slug of workableSlugGuesses(company.name, company.domain)) {
    try {
      const extracted = await fetchWorkable(slug)
      const name = nameFromSnapshot(extracted.snapshot)
      if (name && sameCompanyName(name, company.name)) return { recipe: { method: 'workable', atsSlug: slug, config: {} }, extracted }
    } catch {
      // Not a board (404), or a bad moment; the next guess, or the candidate queue, covers it.
    }
  }
  return null
}

async function knownDomains(db: ServiceClient, domains: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const part of chunk(domains, 200)) {
    const { data, error } = await db.from('companies').select('domain').in('domain', part)
    if (error) throw error
    for (const row of data ?? []) out.add(row.domain)
  }
  return out
}

interface SearchCursor {
  token?: string | null
  finishedAt?: string
}

export interface WorkableSearchReport {
  pages: number
  companies: number
  alreadyKnown: number
  boards: Pick<BoardRunReport, 'active' | 'attached' | 'rejected' | 'transient'>
  /** Companies whose board couldn't be guessed, added for evaluation. */
  candidates: number
  unstarted: number
  finished: boolean
}

export interface WorkableSearchOptions {
  /** Stop reading pages once this many unknown companies are waiting. */
  batch?: number
  /** Stop starting companies after this long. */
  maxMs?: number
  log?: Log
}

/**
 * Reads search pages from the saved position until a batch of companies we don't know is waiting, then finds each one's
 * board. A run cut short saves the page of the first company it didn't get to, so the next run resumes there: nothing
 * is lost, and the pages already handled aren't read again (finding a board is slow, so most runs end this way).
 */
export async function runWorkableSearch(db: ServiceClient, options: WorkableSearchOptions = {}): Promise<WorkableSearchReport | { done: true }> {
  const log = options.log ?? noop
  const saved = await loadCursor<SearchCursor>(db, 'workable_search')
  if (saved.finishedAt && Date.now() - Date.parse(saved.finishedAt) < REWALK_DAYS * DAY) return { done: true }
  const start = saved.finishedAt ? null : (saved.token ?? null)
  const batch = options.batch ?? 300
  const started = Date.now()

  const known = await knownBoardKeys(db)
  const report: WorkableSearchReport = { pages: 0, companies: 0, alreadyKnown: 0, boards: { active: 0, attached: 0, rejected: 0, transient: 0 }, candidates: 0, unstarted: 0, finished: false }
  const waiting = new Map<string, WorkableSearchCompany>()
  /** The page token each waiting company was read from (`null` is the first page). */
  const pageOf = new Map<string, string | null>()
  const seen = new Set<string>()
  let token = start
  for (;;) {
    const pageToken = token
    let page: ReturnType<typeof parseWorkableSearch>
    try {
      const params = new URLSearchParams({ query: '', location: '', ...(token ? { pageToken: token } : {}) })
      page = parseWorkableSearch((await fetchJson(`${SEARCH_URL}?${params}`, { retries: 2, timeoutMs: 30_000 })).data)
    } catch (err) {
      // A token from an old walk can stop working; begin again rather than stall.
      log(`workable search page ${report.pages + 1}: ${String((err as Error).message).slice(0, 120)}`)
      if (token && !report.pages) await saveCursor(db, 'workable_search', {})
      break
    }
    report.pages += 1
    const domains = page.companies.flatMap((c) => (c.domain ? [c.domain] : []))
    const tracked = await knownDomains(db, domains)
    for (const c of page.companies) {
      if (seen.has(c.id)) continue
      seen.add(c.id)
      report.companies += 1
      if (c.domain && tracked.has(c.domain)) {
        report.alreadyKnown += 1
        continue
      }
      waiting.set(c.id, c)
      pageOf.set(c.id, pageToken)
    }
    token = page.next
    if (!token) {
      report.finished = true
      break
    }
    if (waiting.size >= batch) break
    await new Promise((r) => setTimeout(r, SEARCH_PAUSE_MS))
  }
  log(`workable search: ${report.pages} pages, ${report.companies} companies, ${waiting.size} unknown`)

  const toAdd: Parameters<typeof addCandidates>[1] = []
  /** Where the next run resumes if this one doesn't get through the batch: the page of the first company left over. */
  let resume: { token: string | null } | null = null
  for (const company of waiting.values()) {
    if (options.maxMs && Date.now() - started > options.maxMs) {
      report.unstarted += 1
      resume ??= { token: pageOf.get(company.id) ?? null }
      continue
    }
    try {
      const found = await findBoard(company)
      if (found && !known.has(boardKey(found.recipe))) {
        const result = await activateBoard(db, found.recipe, { allowBoardOnly: true, domain: company.domain ?? undefined, extracted: found.extracted, source: 'workable_search' })
        report.boards[result.outcome] += 1
        known.add(boardKey(found.recipe))
      } else if (!found && company.domain) {
        const where = parseLocation(company.locations.join('; '))
        toAdd.push({
          domain: company.domain,
          name: company.name,
          region: where.regions[0] ?? 'unknown',
          country: where.countries.length === 1 ? where.countries[0] : null,
          from: 'workable_search',
        })
      }
    } catch (err) {
      report.boards.transient += 1
      log(`  workable ${company.name}: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
  }
  report.candidates = await addCandidates(db, toAdd)

  if (report.pages) {
    if (resume) await saveCursor(db, 'workable_search', { token: resume.token })
    else await saveCursor(db, 'workable_search', report.finished ? { finishedAt: new Date().toISOString() } : { token })
  }
  log(`workable search: ${JSON.stringify(report)}`)
  return report
}
