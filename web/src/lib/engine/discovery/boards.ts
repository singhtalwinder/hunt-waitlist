/**
 * Every company on the big ATS vendors, not just the ones we already know about.
 *
 * The vendors don't publish a customer list, but Common Crawl's URL index records every job-board URL it has
 * seen (`jobs.lever.co/acme/…`), so listing the index for a vendor's host gives us the board slugs. A board is
 * then activated directly: its jobs are fetched from the vendor's API, which already proves the source works,
 * so none of the website-based detection in `evaluateCandidate` is needed. The only thing the board can't tell us
 * is the company's own domain, which is how every company is keyed, so that is resolved from job links, the
 * board's name, or a verified guess.
 *
 * Boards are never trusted blindly and never retried needlessly: each outcome is stored as a company row (a
 * placeholder `.invalid` domain for boards with no company behind them), and the normal scrape gate (`planDiff`
 * returns `unchanged`, nothing is written) keeps live-but-quiet boards cheap.
 */
import { chunk } from '@/lib/db/paginate'
import type { Insert } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import { knownBoardKeys, TECH_LABEL_SHARE } from '../discover'
import { saveDetection } from '../detect'
import { toScrapeError } from '../errors'
import { greenhouseBoardName } from '../ats/greenhouse'
import { findAtsFingerprints } from '../ats/fingerprint'
import { HOSTING_DOMAINS, NOISE_DOMAINS } from '../extract/html'
import { runExtractor } from '../extract'
import { fetchJson, fetchHtml, httpFetch, mapLimit } from '../http'
import { classifyIndustry, type Industry } from '../industry'
import { isInMarket, qualifyJobs } from '../qualify'
import { rootDomain } from '../text'
import type { AtsMethod, ExtractedJob, Recipe } from '../types'
import { validateJobs } from '../validate'
import { boardKey, recipeFromUrl, resolveDomain } from './sources'

export type Log = (message: string) => void
const noop: Log = () => undefined

const CDX_ROOT = 'https://index.commoncrawl.org'
/** Common Crawl asks for about one request a second per client. */
const CDX_PAUSE_MS = 600
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Vendor hosts to list, and the ATS each one is. Add a vendor here and the rest follows. */
export const BOARD_HOSTS: { method: AtsMethod; patterns: string[] }[] = [
  { method: 'greenhouse', patterns: ['job-boards.greenhouse.io/*', 'boards.greenhouse.io/*', 'job-boards.eu.greenhouse.io/*'] },
  { method: 'lever', patterns: ['jobs.lever.co/*', 'jobs.eu.lever.co/*'] },
  { method: 'ashby', patterns: ['jobs.ashbyhq.com/*'] },
  { method: 'workable', patterns: ['apply.workable.com/*'] },
]

export const BOARD_METHODS = BOARD_HOSTS.map((h) => h.method)

// ---------------------------------------------------------------------------
// Common Crawl
// ---------------------------------------------------------------------------

const VALID_SLUG = /^[a-z0-9][a-z0-9._%-]{1,59}$/i
/** Site files and vendor pages that sit at the same path depth as a company's board. */
const NOT_A_BOARD = /\.(txt|xml|json|ico|png|jpe?g|gif|svg|css|js|map|html?|webmanifest)$|^(robots|sitemap|favicon|login|signin|signup|search|health|status|static|assets|public|docs?|help|about|pricing|privacy|terms|security|customers|blog|company|contact|demo)$/i

/** Adds the board each URL belongs to. URLs that aren't a company's board (assets, vendor pages) are ignored. */
export function collectBoards(urls: Iterable<string>, into: Map<string, Recipe>, methods: readonly AtsMethod[] = BOARD_METHODS): void {
  for (const url of urls) {
    const recipe = recipeFromUrl(url)
    if (!recipe || !methods.includes(recipe.method as AtsMethod) || !recipe.atsSlug || !VALID_SLUG.test(recipe.atsSlug) || NOT_A_BOARD.test(recipe.atsSlug)) continue
    const key = boardKey(recipe)
    if (!into.has(key)) into.set(key, recipe)
  }
}

/** The `url` field of each line of the index's NDJSON. Malformed lines (a truncated page) are skipped. */
export function parseCdxLines(body: string): string[] {
  const urls: string[] = []
  for (const line of body.split('\n')) {
    if (!line.startsWith('{')) continue
    try {
      const { url } = JSON.parse(line) as { url?: string }
      if (url) urls.push(url)
    } catch {
      // A page cut short mid-line.
    }
  }
  return urls
}

/**
 * One index request. The index sometimes answers 200 with nothing, or 5xx/504 under load; both are retried
 * with backoff because a silent empty page would quietly lose a slice of companies.
 */
async function cdx(crawl: string, params: Record<string, string>, log: Log, attempts = 5): Promise<string> {
  const url = `${CDX_ROOT}/${crawl}-index?${new URLSearchParams({ output: 'json', ...params })}`
  let last = ''
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await sleep(CDX_PAUSE_MS)
    try {
      const res = await httpFetch(url, { allowHttpErrors: true, retries: 0, timeoutMs: 120_000 })
      if (res.status === 200 && res.body.trim()) return res.body
      // Past the last page, or nothing recorded for this prefix: a real answer, not a failure.
      if (res.status === 404 && /No Captures found/i.test(res.body)) return ''
      last = res.status === 200 ? 'empty response' : `HTTP ${res.status}`
    } catch (err) {
      last = String((err as Error).message ?? err).slice(0, 100)
    }
    if (attempt < attempts) await sleep(1500 * 2 ** (attempt - 1))
  }
  throw new Error(`Common Crawl index ${params.url}: ${last}`)
}

export async function latestCrawls(count: number): Promise<string[]> {
  const { data } = await fetchJson<{ id: string }[]>(`${CDX_ROOT}/collinfo.json`, { retries: 2, timeoutMs: 30_000 })
  return data.slice(0, count).map((c) => c.id)
}

async function pageCount(crawl: string, params: Record<string, string>, log: Log): Promise<number> {
  const body = await cdx(crawl, { ...params, showNumPages: 'true' }, log)
  if (!body) return 0
  const pages = Number((JSON.parse(body.split('\n')[0]) as { pages?: number }).pages)
  if (!Number.isFinite(pages)) throw new Error(`Common Crawl returned no page count for ${params.url}`)
  return pages
}

const SHARDS = [...'abcdefghijklmnopqrstuvwxyz0123456789']

/** Reads every page of one URL query, adding the boards found. */
async function readQuery(crawl: string, params: Record<string, string>, into: Map<string, Recipe>, methods: readonly AtsMethod[], maxPages: number, log: Log): Promise<{ pages: number; read: number }> {
  const pages = Math.min(await pageCount(crawl, params, log), maxPages)
  let read = 0
  for (let page = 0; page < pages; page += 1) {
    try {
      collectBoards(parseCdxLines(await cdx(crawl, { ...params, fl: 'url', filter: 'status:200', page: String(page) }, log)), into, methods)
      read += 1
    } catch (err) {
      // One bad page costs a slice, not the crawl; the next crawl or run covers it.
      log(`  ${params.url} page ${page + 1}/${pages}: ${String((err as Error).message).slice(0, 100)}`)
    }
  }
  return { pages, read }
}

export interface CrawlOptions {
  methods?: readonly AtsMethod[]
  /** Recent monthly crawls to read. Each one contains boards the others missed. */
  crawls?: number
  maxPagesPerQuery?: number
  log?: Log
}

/**
 * Board slugs for each vendor from the most recent crawls. A query too big for the public index (it times
 * out) is split by the first letter of the slug and read in pieces.
 */
export async function fetchCommonCrawlBoards(options: CrawlOptions = {}): Promise<Map<string, Recipe>> {
  const log = options.log ?? noop
  const methods = options.methods ?? BOARD_METHODS
  const maxPages = options.maxPagesPerQuery ?? 200
  const found = new Map<string, Recipe>()
  const crawls = await latestCrawls(options.crawls ?? 2)
  let failedQueries = 0
  let queries = 0

  for (const crawl of crawls) {
    for (const host of BOARD_HOSTS.filter((h) => methods.includes(h.method))) {
      for (const pattern of host.patterns) {
        queries += 1
        const before = found.size
        let complete = false
        try {
          const { pages, read } = await readQuery(crawl, { url: pattern }, found, methods, maxPages, log)
          complete = read === pages
        } catch (err) {
          log(`  ${crawl} ${pattern}: ${String((err as Error).message).slice(0, 100)}`)
        }
        if (!complete) {
          // The whole query is too heavy for the public index (it times out): read it in pieces by first letter.
          log(`  ${crawl} ${pattern}: incomplete, reading it in pieces`)
          const base = pattern.replace(/\*$/, '')
          let ok = 0
          for (const shard of SHARDS) {
            try {
              await readQuery(crawl, { url: `${base}${shard}`, matchType: 'prefix' }, found, methods, maxPages, log)
              ok += 1
            } catch {
              // Most letters are small; a failing one costs only its slice.
            }
          }
          if (!ok) failedQueries += 1
        }
        log(`${crawl} ${pattern}: +${found.size - before} boards (${found.size} total)`)
      }
    }
  }
  if (!found.size && failedQueries) throw new Error(`Common Crawl returned no boards (${failedQueries}/${queries} queries failed)`)
  return found
}

// ---------------------------------------------------------------------------
// Resolving the company behind a board
// ---------------------------------------------------------------------------

/** The stored key for a board with no company of its own. `.invalid` can never be a real site. */
export function placeholderDomain(recipe: Recipe): string {
  const slug = (recipe.atsSlug ?? '').toLowerCase().replace(/[^a-z0-9.-]/g, '-')
  return `${slug}.${recipe.method}.invalid`
}

const titleCase = (s: string) =>
  s
    .replace(/[-_.]+/g, ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .trim()

/** A readable name for a board whose vendor gives none (Lever, Ashby): `acme-corp` → `Acme Corp`. */
export function nameFromSlug(slug: string): string {
  return titleCase(decodeURIComponent(slug))
}

/** The company name the vendor reports for a board, when it reports one. */
async function boardName(recipe: Recipe): Promise<string | null> {
  const slug = recipe.atsSlug!
  if (recipe.method === 'greenhouse') return greenhouseBoardName(slug)
  if (recipe.method === 'workable') {
    try {
      const { data } = await fetchJson<{ name?: string }>(`https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}`, { retries: 1, timeoutMs: 15_000 })
      return typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 80) : null
    } catch {
      return null
    }
  }
  return null
}

/**
 * Greenhouse and others link jobs to the company's own careers site (`stripe.com/jobs/search?gh_jid=…`).
 * Several jobs agreeing on a domain is the strongest evidence there is.
 */
export function domainFromJobUrls(jobs: { url: string; applyUrl: string | null }[]): string | null {
  const votes = new Map<string, number>()
  for (const job of jobs) {
    for (const url of [job.url, job.applyUrl]) {
      if (!url || findAtsFingerprints(url).length) continue
      const domain = rootDomain(url)
      if (!domain || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain) || !/\.[a-z]{2,}$/i.test(domain)) continue
      votes.set(domain, (votes.get(domain) ?? 0) + 1)
    }
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1])
  return best && best[1] >= Math.min(2, jobs.length) ? best[0] : null
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Domains a board's company plausibly lives at, most likely first. */
export function guessDomains(slug: string): string[] {
  const base = decodeURIComponent(slug).toLowerCase().replace(/[^a-z0-9-]/g, '')
  const labels = [...new Set([base.replace(/-/g, ''), base])].filter((l) => l.length >= 3)
  const asDomain = /^[a-z0-9-]+\.[a-z]{2,}$/i.test(decodeURIComponent(slug)) ? [decodeURIComponent(slug).toLowerCase()] : []
  return [...asDomain, ...labels.flatMap((l) => ['com', 'io', 'ai', 'co'].map((tld) => `${l}.${tld}`))]
}

/**
 * A guessed site belongs to the board when it links to that very board, or its title names the company.
 * A shared word alone is not enough: `mercury.com` and a Mercury hospital are both "Mercury".
 */
export function siteVouchesFor(html: string, url: string, recipe: Recipe, names: string[]): boolean {
  const key = boardKey(recipe)
  if (findAtsFingerprints(`${url}\n${html}`).some((fp) => boardKey({ method: fp.method, atsSlug: fp.slug, config: fp.config ?? {} }) === key)) return true
  const title = normalize((html.match(/<title[^>]*>([^<]*)/i)?.[1] ?? '') + ' ' + (html.match(/property=["']og:site_name["'][^>]*content=["']([^"']*)/i)?.[1] ?? ''))
  return names.some((n) => {
    const k = normalize(n)
    return k.length >= 4 && title.includes(k)
  })
}

/**
 * The company's domain if its homepage vouches for this board (see `siteVouchesFor`), else null. A guessed domain
 * that redirects somewhere else (`helius.co` → `helius.co.nz`) is a different company's site, so guesses must stay put.
 */
async function vouchedDomain(domain: string, recipe: Recipe, names: string[], mustStay: boolean): Promise<string | null> {
  try {
    const res = await fetchHtml(`https://${domain}`, { retries: 0, timeoutMs: 10_000 })
    const landed = rootDomain(res.url) ?? domain
    if (mustStay && landed !== rootDomain(domain)) return null
    return siteVouchesFor(res.body, res.url, recipe, names) ? landed : null
  } catch {
    // Not a site, or not reachable.
    return null
  }
}

async function resolveBoardDomain(recipe: Recipe, name: string, hasRealName: boolean, jobs: ExtractedJob[]): Promise<{ domain: string; how: string } | null> {
  const fromJobs = domainFromJobUrls(jobs)
  if (fromJobs) return { domain: fromJobs, how: 'job links' }

  const names = [name, nameFromSlug(recipe.atsSlug!)]
  // A name lookup returns whichever company has that name ("OpenUp" the travel site), so the site must vouch for the board.
  if (hasRealName) {
    const found = await resolveDomain(name)
    if (found && !NOISE_DOMAINS.test(found) && !HOSTING_DOMAINS.test(found)) {
      const domain = await vouchedDomain(found, recipe, names, false)
      if (domain) return { domain, how: 'name lookup' }
    }
  }

  for (const guess of guessDomains(recipe.atsSlug!)) {
    const domain = await vouchedDomain(guess, recipe, names, true)
    if (domain) return { domain, how: 'site check' }
  }
  return null
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

/** Boards we gave up on (no company found, nothing to scrape) are looked at again after this long. */
const REPROBE_AFTER_DAYS = 30
/** Errors that say the board doesn't exist, as opposed to a bad moment. */
const GONE = new Set(['config', 'http_4xx'])

export type BoardOutcome = 'active' | 'attached' | 'rejected' | 'transient'
export interface BoardResult {
  outcome: BoardOutcome
  reason: string
}

/** What reading a board and finding its company turned up. Nothing here touches the database. */
export type Assessment =
  | { kind: 'transient'; reason: string }
  | { kind: 'rejected'; reason: string }
  | {
      kind: 'ok'
      name: string
      domain: string
      how: string
      jobs: number
      q: ReturnType<typeof qualifyJobs>
      industry: Industry | null
    }

/** Fetches the board, checks it is worth tracking, and finds the company behind it. Never throws. */
export async function assessBoard(recipe: Recipe): Promise<Assessment> {
  let jobs: ExtractedJob[]
  try {
    jobs = validateJobs((await runExtractor(recipe)).jobs).valid
  } catch (err) {
    const e = toScrapeError(err)
    // A timeout or 5xx says nothing about the board: leave it unrecorded so the next run tries again.
    if (!GONE.has(e.errorClass)) return { kind: 'transient', reason: e.message.slice(0, 120) }
    return { kind: 'rejected', reason: `Board not found (${e.errorClass})` }
  }

  const q = qualifyJobs(jobs)
  // A board with no openings right now is kept: the scrape gate makes watching it nearly free.
  if (jobs.length && !isInMarket(q)) return { kind: 'rejected', reason: `None of the ${jobs.length} roles has a usable location` }

  const reported = await boardName(recipe)
  const name = reported ?? nameFromSlug(recipe.atsSlug!)
  const resolved = await resolveBoardDomain(recipe, name, !!reported, jobs)
  if (!resolved) return { kind: 'rejected', reason: 'Could not find the company website for this board' }
  const { domain } = resolved

  const AGENCY = 'Recruitment or staffing agency: listings are for other employers'
  if (isRecruitmentFirm({ name, domain })) return { kind: 'rejected', reason: AGENCY }

  const sample = jobs.slice(0, 60)
  const industry = await classifyIndustry(
    { name, domain, titles: sample.map((j) => j.title), departments: sample.flatMap((j) => (j.department ? [j.department] : [])) },
    // The industry backfill labels the rest with a model later; this stays free.
    { useLlm: false },
  ).catch(() => null)
  if (industry === 'staffing') return { kind: 'rejected', reason: AGENCY }

  return { kind: 'ok', name, domain, how: resolved.how, jobs: jobs.length, q, industry }
}

async function recordRejected(db: ServiceClient, recipe: Recipe, reason: string): Promise<void> {
  const row: Insert<'companies'> = {
    domain: placeholderDomain(recipe),
    name: `${recipe.atsSlug} (${recipe.method} board)`,
    website: null,
    status: 'rejected',
    discovered_from: 'common_crawl',
    review_reason: reason.slice(0, 300),
    evaluated_at: new Date().toISOString(),
    discovery_hint: recipe as never,
  }
  const { error } = await db.from('companies').upsert(row, { onConflict: 'domain' })
  if (error) throw error
}

/**
 * Turns one board into an active company, or records why not. Never throws for a site problem (a dead board,
 * an odd response); only database errors escape.
 */
export async function activateBoard(db: ServiceClient, recipe: Recipe): Promise<BoardResult> {
  const a = await assessBoard(recipe)
  if (a.kind === 'transient') return { outcome: 'transient', reason: a.reason }
  if (a.kind === 'rejected') {
    await recordRejected(db, recipe, a.reason)
    return { outcome: 'rejected', reason: a.reason }
  }
  const { name, domain, q, industry } = a
  const reject = async (reason: string): Promise<BoardResult> => {
    await recordRejected(db, recipe, reason)
    return { outcome: 'rejected', reason }
  }

  const { data: existing } = await db.from('companies').select('id, status, industry, company_sources(id)').eq('domain', domain).maybeSingle()
  const hasSource = Array.isArray(existing?.company_sources) ? existing.company_sources.length > 0 : !!existing?.company_sources
  if (existing && (hasSource || existing.status === 'paused')) return reject(`Already tracked as ${domain}`)

  const now = new Date().toISOString()
  const evidence = `Auto-approved: ${recipe.method} board "${recipe.atsSlug}" found in Common Crawl (domain from ${a.how}), ${a.jobs} open roles`
  const fields = {
    name,
    website: `https://${domain}`,
    status: 'active' as const,
    health: 'healthy' as const,
    region: q.region ?? 'unknown',
    ...(industry && !existing?.industry ? { industry } : {}),
    ...(a.jobs ? { is_tech: q.techShare >= TECH_LABEL_SHARE } : {}),
    review_reason: evidence,
    evaluated_at: now,
    next_scrape_at: now,
    discovery_hint: recipe as never,
  }

  let companyId: string
  if (existing) {
    // A company we found earlier (a seed, a Wikidata employer) that had no readable job source until now.
    const { error } = await db.from('companies').update(fields).eq('id', existing.id)
    if (error) throw error
    companyId = existing.id
  } else {
    const { data, error } = await db
      .from('companies')
      .upsert({ domain, discovered_from: 'common_crawl', ...fields }, { onConflict: 'domain', ignoreDuplicates: true })
      .select('id')
    if (error) throw error
    // Another worker claimed this domain first (two boards for one company).
    if (!data?.[0]) return reject(`Already tracked as ${domain}`)
    companyId = data[0].id
  }

  await saveDetection(db, companyId, { recipe, confidence: 0.9, jobsFound: a.jobs, careersUrl: null, evidence })
  return { outcome: existing ? 'attached' : 'active', reason: evidence }
}

export interface BoardRunReport {
  found: number
  alreadyTracked: number
  recentlyProbed: number
  probed: number
  active: number
  attached: number
  rejected: number
  transient: number
}

/** Placeholder rows written recently enough that the board need not be looked at again. */
async function recentlyProbedBoards(db: ServiceClient, boards: Recipe[]): Promise<Set<string>> {
  const cutoff = Date.now() - REPROBE_AFTER_DAYS * 86_400_000
  const out = new Set<string>()
  for (const part of chunk(boards, 200)) {
    const { data, error } = await db.from('companies').select('domain, evaluated_at').in('domain', part.map(placeholderDomain))
    if (error) throw error
    for (const row of data ?? []) if (row.evaluated_at && Date.parse(row.evaluated_at) > cutoff) out.add(row.domain)
  }
  return out
}

export interface BoardRunOptions {
  /** Boards to take on in one run; the rest wait for the next. Shuffled so a capped run doesn't always start at "a". */
  limit?: number
  concurrency?: number
  /** Stop starting new boards after this long, so a run fits its task's time limit. The rest waits for the next run. */
  maxMs?: number
  /** Skip the crawl and use these boards (tests, replays). */
  boards?: Map<string, Recipe>
  crawl?: CrawlOptions
  /** Boards already scraped. Loaded from the database when not given. */
  knownBoards?: ReadonlySet<string>
  log?: Log
}

export async function runBoardDiscovery(db: ServiceClient, options: BoardRunOptions = {}): Promise<BoardRunReport> {
  const log = options.log ?? noop
  const boards = options.boards ?? (await fetchCommonCrawlBoards({ ...options.crawl, log }))
  const report: BoardRunReport = { found: boards.size, alreadyTracked: 0, recentlyProbed: 0, probed: 0, active: 0, attached: 0, rejected: 0, transient: 0 }

  const known = options.knownBoards ?? (await knownBoardKeys(db))
  const fresh = [...boards].filter(([key]) => !known.has(key)).map(([, recipe]) => recipe)
  report.alreadyTracked = boards.size - fresh.length
  const skip = await recentlyProbedBoards(db, fresh)
  const due = fresh.filter((r) => !skip.has(placeholderDomain(r)))
  report.recentlyProbed = fresh.length - due.length

  const queue = due
    .map((recipe) => ({ recipe, sort: Math.random() }))
    .sort((a, b) => a.sort - b.sort)
    .slice(0, options.limit ?? 1000)
    .map((x) => x.recipe)
  log(`boards: ${boards.size} found, ${report.alreadyTracked} already tracked, ${report.recentlyProbed} probed recently, ${due.length} to do, taking ${queue.length}`)

  let done = 0
  const started = Date.now()
  await mapLimit(queue, options.concurrency ?? 8, async (recipe) => {
    if (options.maxMs && Date.now() - started > options.maxMs) return
    try {
      const result = await activateBoard(db, recipe)
      report.probed += 1
      report[result.outcome] += 1
    } catch (err) {
      report.transient += 1
      log(`  ${recipe.method}:${recipe.atsSlug} failed: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
    }
    if (++done % 50 === 0) log(`  ${done}/${queue.length} · active ${report.active} · attached ${report.attached} · rejected ${report.rejected} · transient ${report.transient}`)
  })
  log(`boards: ${JSON.stringify(report)}`)
  return report
}
