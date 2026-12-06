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
 * Common Crawl is not the only listing. The same activation takes boards from the older crawls and the Wayback Machine
 * (`archive.ts`), Workable's own job search (`workable-search.ts`) and search engine results (`web-search.ts`).
 *
 * Boards are never trusted blindly and never retried needlessly: each outcome is stored as a company row, and the
 * normal scrape gate (`planDiff` returns `unchanged`, nothing is written) keeps live-but-quiet boards cheap.
 *
 * A board whose company site can't be found is still a real employer with real openings, so it is tracked under a
 * placeholder `.invalid` domain (see `companies/identity.ts`) instead of being thrown away; `resolvePlaceholderDomains`
 * keeps looking for the site and moves the company onto it when it turns up. Only a board with nothing open, no
 * company behind it, or no usable job locations is recorded as rejected.
 */
import { PLACEHOLDER_SUFFIX } from '@/lib/companies/identity'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { Insert, Update } from '@/lib/db/types'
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
import { saveCompanyLogo } from '../logo'
import { isInMarket, qualifyJobs } from '../qualify'
import { rootDomain } from '../text'
import type { AtsMethod, ExtractedJob, ExtractResult, Recipe } from '../types'
import { validateJobs } from '../validate'
import { boardKey, recipeFromUrl, resolveDomain } from './sources'
import { domainFromJobUrls, domainsFromDescriptions, vendorWebsite } from './board-evidence'

export { domainFromJobUrls, domainsFromDescriptions, vendorWebsite }

export type Log = (message: string) => void
const noop: Log = () => undefined

const CDX_ROOT = 'https://index.commoncrawl.org'
/** Common Crawl asks for about one request a second per client. */
const CDX_PAUSE_MS = 600
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** How to split a Common Crawl query that is too big for one request. Path = first letter of the slug (`jobs.lever.co/a…`); host = first letter of the subdomain (`s*.jobs.personio.de`). */
export type BoardShard = 'path' | 'host'

export function shardUrl(pattern: string, letter: string, mode: BoardShard = 'path'): string {
  if (mode === 'host') return pattern.replace(/^\*/, `${letter}*`)
  return `${pattern.replace(/\*$/, '')}${letter}`
}

/**
 * Vendor hosts to list, and the ATS each one is. Add a vendor here and the rest follows.
 *
 * Greenhouse/Lever/Ashby/Workable are US-heavy. Personio, Teamtailor, Recruitee, SmartRecruiters and Pinpoint
 * are how European (and many UK) companies actually post jobs; they are crawled on their own schedule so they
 * don't starve behind the US vendors.
 */
export const BOARD_HOSTS: { method: AtsMethod; patterns: string[]; shard?: BoardShard }[] = [
  { method: 'greenhouse', patterns: ['job-boards.greenhouse.io/*', 'boards.greenhouse.io/*', 'job-boards.eu.greenhouse.io/*'] },
  { method: 'lever', patterns: ['jobs.lever.co/*', 'jobs.eu.lever.co/*'] },
  { method: 'ashby', patterns: ['jobs.ashbyhq.com/*'] },
  { method: 'workable', patterns: ['apply.workable.com/*'] },
  { method: 'smartrecruiters', patterns: ['jobs.smartrecruiters.com/*', 'careers.smartrecruiters.com/*'] },
  { method: 'personio', patterns: ['*.jobs.personio.de/*', '*.jobs.personio.com/*'], shard: 'host' },
  { method: 'teamtailor', patterns: ['*.teamtailor.com/*'], shard: 'host' },
  { method: 'recruitee', patterns: ['*.recruitee.com/*'], shard: 'host' },
  { method: 'pinpoint', patterns: ['*.pinpointhq.com/*'], shard: 'host' },
  // The vendors below are smaller, or used by smaller employers, and are crawled on their own schedule too.
  { method: 'bamboohr', patterns: ['*.bamboohr.com/careers*'], shard: 'host' },
  { method: 'jobvite', patterns: ['jobs.jobvite.com/*'] },
  { method: 'rippling', patterns: ['ats.rippling.com/*'] },
  { method: 'gem', patterns: ['jobs.gem.com/*'] },
  { method: 'hibob', patterns: ['*.careers.hibob.com/*'], shard: 'host' },
  { method: 'breezy', patterns: ['*.breezy.hr/*'], shard: 'host' },
  { method: 'jazzhr', patterns: ['*.applytojob.com/*'], shard: 'host' },
  { method: 'icims', patterns: ['*.icims.com/*'], shard: 'host' },
  { method: 'zohorecruit', patterns: ['*.zohorecruit.com/*'], shard: 'host' },
  // Large employers. Every Workday tenant and Oracle pod has its own host, so these are listed by subdomain.
  { method: 'workday', patterns: ['*.myworkdayjobs.com/*'], shard: 'host' },
  { method: 'oracle', patterns: ['*.oraclecloud.com/*'], shard: 'host' },
]

export const BOARD_METHODS = BOARD_HOSTS.map((h) => h.method)
/** The original Common Crawl pass: US-centric vendors that already fill most of the index. */
export const CORE_BOARD_METHODS = ['greenhouse', 'lever', 'ashby', 'workable'] as const satisfies readonly AtsMethod[]
/** Vendors used heavily in Europe and the UK. Mined on a separate schedule. */
export const EUROPE_BOARD_METHODS = ['personio', 'teamtailor', 'recruitee', 'smartrecruiters', 'pinpoint'] as const satisfies readonly AtsMethod[]
/** The rest of the vendors whose boards can be listed: mostly small and mid-size employers. */
export const MORE_BOARD_METHODS = ['bamboohr', 'jobvite', 'rippling', 'gem', 'hibob', 'breezy', 'jazzhr', 'icims', 'zohorecruit'] as const satisfies readonly AtsMethod[]
/** Where most large employers post. Workday blocks datacenter IPs, so these need `WORKDAY_PROXY_URL` to get far. */
export const ENTERPRISE_BOARD_METHODS = ['workday', 'oracle'] as const satisfies readonly AtsMethod[]

/** Where a board was listed from. Stored as the company's `discovered_from` and named in its evidence. */
export type BoardSource = 'common_crawl' | 'wayback' | 'workable_search' | 'web_search'
const SOURCE_LABEL: Record<BoardSource, string> = {
  common_crawl: 'Common Crawl',
  wayback: "the Wayback Machine's index",
  workable_search: "Workable's job search",
  web_search: 'web search results',
}

// ---------------------------------------------------------------------------
// Common Crawl
// ---------------------------------------------------------------------------

const VALID_SLUG = /^[a-z0-9][a-z0-9._%-]{1,59}$/i
/** Gem's own customer slugs may start with a dash (`jobs.gem.com/-joinforage`). */
const GEM_DASH_SLUG = /^-[a-z0-9][a-z0-9._%-]{1,58}$/i
const validSlug = (method: AtsMethod, slug: string): boolean => VALID_SLUG.test(slug) || (method === 'gem' && GEM_DASH_SLUG.test(slug))
/** Site files and vendor pages that sit at the same path depth as a company's board. */
const NOT_A_BOARD = /\.(txt|xml|json|ico|png|jpe?g|gif|svg|css|js|map|html?|webmanifest)$|^(robots|sitemap|favicon|login|signin|signup|search|health|status|static|assets|public|docs?|help|about|pricing|privacy|terms|security|customers|blog|company|contact|demo)$/i
/** Path words a Workday or Oracle URL can carry where the careers site's name would be. */
const NOT_A_SITE = /^(jobs?|apply|details|userhome|introduceyourself|requisitions)$/i

/** Workday and Oracle boards are a careers site on a host, so the site name has to look like one too. */
function validSite(recipe: Recipe): boolean {
  if (recipe.method !== 'workday' && recipe.method !== 'oracle') return true
  const site = (recipe.config as { site?: unknown }).site
  return typeof site === 'string' && /^[A-Za-z0-9_-]{2,80}$/.test(site) && !NOT_A_BOARD.test(site) && !NOT_A_SITE.test(site)
}

/** Adds the board each URL belongs to. URLs that aren't a company's board (assets, vendor pages) are ignored. */
export function collectBoards(urls: Iterable<string>, into: Map<string, Recipe>, methods: readonly AtsMethod[] = BOARD_METHODS): void {
  for (const url of urls) {
    const recipe = recipeFromUrl(url)
    if (!recipe || !methods.includes(recipe.method as AtsMethod) || !recipe.atsSlug || !validSlug(recipe.method as AtsMethod, recipe.atsSlug) || NOT_A_BOARD.test(recipe.atsSlug) || !validSite(recipe)) continue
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

export async function latestCrawls(count: number, skip = 0): Promise<string[]> {
  const { data } = await fetchJson<{ id: string }[]>(`${CDX_ROOT}/collinfo.json`, { retries: 2, timeoutMs: 30_000 })
  return data.slice(skip, skip + count).map((c) => c.id)
}

/** Recent crawls a daily run rotates through, one a day, so every crawl is read without any one run taking longer. */
export const CRAWL_ROTATION = 3
/** Which of the recent crawls a run on this date reads (0 = the newest). */
export const crawlOffsetFor = (now = Date.now()): number => Math.floor(now / 86_400_000) % CRAWL_ROTATION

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
  /** How many of the newest crawls to leave out first (see `crawlOffsetFor`). */
  crawlOffset?: number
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
  const crawls = await latestCrawls(options.crawls ?? 2, options.crawlOffset ?? 0)
  let failedQueries = 0
  let queries = 0

  for (const crawl of crawls) {
    for (const host of BOARD_HOSTS.filter((h) => methods.includes(h.method))) {
      for (const pattern of host.patterns) {
        queries += 1
        const before = found.size
        try {
          await readQuery(crawl, { url: pattern }, found, methods, maxPages, log)
        } catch (err) {
          // The whole query is too heavy for the public index (it times out): read it in pieces by first letter.
          log(`  ${crawl} ${pattern}: ${String((err as Error).message).slice(0, 100)}; reading it in pieces`)
          const mode = host.shard ?? 'path'
          let ok = 0
          for (const shard of SHARDS) {
            try {
              const url = shardUrl(pattern, shard, mode)
              // Host wildcards are already a glob (`s*.jobs.personio.de/*`); path shards are a prefix (`jobs.lever.co/a`).
              await readQuery(crawl, mode === 'host' ? { url } : { url, matchType: 'prefix' }, found, methods, maxPages, log)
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
  return `${slug}.${recipe.method}${PLACEHOLDER_SUFFIX}`
}

const titleCase = (s: string) =>
  s
    .replace(/[-_.]+/g, ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .trim()

/** A readable name for a board whose vendor gives none (Lever, Ashby): `acme-corp` → `Acme Corp`. */
export function nameFromSlug(slug: string): string {
  const decoded = decodeURIComponent(slug)
  // iCIMS and Rippling name boards after the careers site ("careers-acme", "acme-careers"), not the company.
  const bare = decoded.replace(/^(?:careers?|jobs)[-.]/i, '').replace(/[-.](?:careers?|jobs)$/i, '')
  return titleCase(bare.length >= 3 ? bare : decoded)
}

/** Company name already in the board JSON (Workable's widget). Avoids a second request that burns the rate limit. */
export function nameFromSnapshot(snapshot: string): string | null {
  try {
    const name = (JSON.parse(snapshot) as { name?: unknown }).name
    return typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : null
  } catch {
    return null
  }
}

/** The company name the vendor reports for a board, when it reports one. */
async function boardName(recipe: Recipe, snapshot?: string): Promise<string | null> {
  const fromSnapshot = snapshot ? nameFromSnapshot(snapshot) : null
  if (fromSnapshot) return fromSnapshot
  if (recipe.method === 'greenhouse') return greenhouseBoardName(recipe.atsSlug!)
  return null
}

const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const GENERIC_TLDS = ['com', 'io', 'ai', 'co']
/** TLDs that actually belong to companies on this vendor, tried first. `.com`/`.io` still follow for global names. */
const TLDS_BY_METHOD: Partial<Record<AtsMethod, string[]>> = {
  personio: ['de', 'at', 'ch', 'fr', 'nl', 'com', 'io'],
  teamtailor: ['se', 'no', 'fi', 'dk', 'com', 'io'],
  recruitee: ['nl', 'de', 'fr', 'pl', 'com', 'io'],
  smartrecruiters: ['com', 'de', 'fr', 'co.uk', 'nl'],
  pinpoint: ['co.uk', 'ie', 'com', 'io'],
}

/** Domains a board's company plausibly lives at, most likely first. */
export function guessDomains(slug: string, method?: AtsMethod): string[] {
  const decoded = decodeURIComponent(slug).toLowerCase()
  const base = decoded.replace(/[^a-z0-9-]/g, '')
  const labels = [...new Set([base.replace(/-/g, ''), base])].filter((l) => l.length >= 3)
  const asDomain = /^[a-z0-9-]+(?:\.[a-z]{2,}){1,2}$/i.test(decoded) ? [decoded] : []
  const tlds = method && TLDS_BY_METHOD[method] ? TLDS_BY_METHOD[method]! : [...GENERIC_TLDS, 'de', 'fr', 'co.uk', 'nl', 'com.sg', 'jp', 'in']
  return [...asDomain, ...labels.flatMap((l) => tlds.map((tld) => `${l}.${tld}`))]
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

async function resolveBoardDomain(recipe: Recipe, name: string, hasRealName: boolean, jobs: ExtractedJob[], known?: string): Promise<{ domain: string; how: string } | null> {
  if (known) return { domain: known, how: 'listing source' }
  const fromJobs = domainFromJobUrls(jobs)
  if (fromJobs) return { domain: fromJobs, how: 'job links' }

  const declared = await vendorWebsite(recipe)
  if (declared) return { domain: declared, how: 'vendor website' }

  const names = [name, nameFromSlug(recipe.atsSlug!)]
  // Sites the postings themselves point at: the company's own, whatever its country suffix.
  for (const lead of domainsFromDescriptions(jobs)) {
    const domain = await vouchedDomain(lead, recipe, names, false)
    if (domain) return { domain, how: 'job descriptions' }
  }
  // A name lookup returns whichever company has that name ("OpenUp" the travel site), so the site must vouch for the board.
  if (hasRealName) {
    const found = await resolveDomain(name)
    if (found && !NOISE_DOMAINS.test(found) && !HOSTING_DOMAINS.test(found)) {
      const domain = await vouchedDomain(found, recipe, names, false)
      if (domain) return { domain, how: 'name lookup' }
    }
  }

  const guesses = guessDomains(recipe.atsSlug!, recipe.method as AtsMethod)
  for (const part of chunk(guesses, 4)) {
    const settled = await mapLimit(part, 4, (guess) => vouchedDomain(guess, recipe, names, true))
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) return { domain: s.value, how: 'site check' }
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Activation
// ---------------------------------------------------------------------------

/** Boards we gave up on (no company found, nothing to scrape) are looked at again after this long. */
const REPROBE_AFTER_DAYS = 30
/** Why a board with open roles was once turned down for want of a company site. Those are now tracked by their board (see `reviveBoardOnly`). */
export const NO_WEBSITE_REASON = 'Could not find the company website for this board'
const NO_WEBSITE_EMPTY_REASON = `${NO_WEBSITE_REASON}, and it has no open roles`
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
      /** No company site was found: `domain` is the board's placeholder, and the company is tracked by its board alone. */
      boardOnly: boolean
    }

export interface AssessOptions {
  /** Track a board whose company site can't be found under a placeholder domain, instead of rejecting it. */
  allowBoardOnly?: boolean
  /** The company's domain, when the source that listed the board already says it (Workable's search does). */
  domain?: string
  /** The board as the source already read it, so it isn't fetched twice from a throttled vendor. */
  extracted?: ExtractResult
}

/** Workday and Oracle boards can be thousands of jobs; a sample is enough to judge one, and the scrape reads the rest. */
const SAMPLED = new Set<string>(['workday', 'oracle'])

/** Fetches the board, checks it is worth tracking, and finds the company behind it. Never throws. */
export async function assessBoard(recipe: Recipe, options: AssessOptions = {}): Promise<Assessment> {
  let jobs: ExtractedJob[]
  let snapshot = ''
  try {
    const extracted = options.extracted ?? (await runExtractor(recipe, { sample: SAMPLED.has(recipe.method) }))
    snapshot = extracted.snapshot
    jobs = validateJobs(extracted.jobs).valid
  } catch (err) {
    const e = toScrapeError(err)
    // A timeout or 5xx says nothing about the board: leave it unrecorded so the next run tries again. Neither does a
    // 403, which is how Workday and others turn away a datacenter IP.
    if (!GONE.has(e.errorClass) || e.status === 403) return { kind: 'transient', reason: e.message.slice(0, 120) }
    return { kind: 'rejected', reason: `Board not found (${e.errorClass})` }
  }

  const q = qualifyJobs(jobs)
  // A board with no openings right now is kept: the scrape gate makes watching it nearly free.
  if (jobs.length && !isInMarket(q)) return { kind: 'rejected', reason: `None of the ${jobs.length} roles has a usable location` }

  const reported = await boardName(recipe, snapshot)
  const name = reported ?? nameFromSlug(recipe.atsSlug!)
  const found = await resolveBoardDomain(recipe, name, !!reported, jobs, options.domain)
  // Without a site the board is all there is to go on, so there has to be something on it worth tracking.
  if (!found && !options.allowBoardOnly) return { kind: 'rejected', reason: NO_WEBSITE_REASON }
  if (!found && !jobs.length) return { kind: 'rejected', reason: NO_WEBSITE_EMPTY_REASON }
  const resolved = found ?? { domain: placeholderDomain(recipe), how: 'job board only' }
  const boardOnly = !found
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

  return { kind: 'ok', name, domain, how: resolved.how, jobs: jobs.length, q, industry, boardOnly }
}

async function recordRejected(db: ServiceClient, recipe: Recipe, reason: string, source: BoardSource): Promise<void> {
  const row: Insert<'companies'> = {
    domain: placeholderDomain(recipe),
    name: `${recipe.atsSlug} (${recipe.method} board)`,
    website: null,
    status: 'rejected',
    discovered_from: source,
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
export async function activateBoard(db: ServiceClient, recipe: Recipe, options: AssessOptions & { source?: BoardSource } = {}): Promise<BoardResult> {
  const source = options.source ?? 'common_crawl'
  const a = await assessBoard(recipe, options)
  if (a.kind === 'transient') return { outcome: 'transient', reason: a.reason }
  if (a.kind === 'rejected') {
    await recordRejected(db, recipe, a.reason, source)
    return { outcome: 'rejected', reason: a.reason }
  }
  const { name, domain, q, industry, boardOnly } = a
  const reject = async (reason: string): Promise<BoardResult> => {
    await recordRejected(db, recipe, reason, source)
    return { outcome: 'rejected', reason }
  }

  const { data: existing } = await db.from('companies').select('id, status, industry, company_sources(id)').eq('domain', domain).maybeSingle()
  const hasSource = Array.isArray(existing?.company_sources) ? existing.company_sources.length > 0 : !!existing?.company_sources
  if (existing && (hasSource || existing.status === 'paused')) {
    // A company tracked by its board alone lives under the board's own placeholder, so recording a rejection would overwrite it.
    if (boardOnly) return { outcome: 'rejected', reason: `Already tracked as ${domain}` }
    return reject(`Already tracked as ${domain}`)
  }

  const now = new Date().toISOString()
  const evidence = boardOnly
    ? `Auto-approved: ${recipe.method} board "${recipe.atsSlug}" found in ${SOURCE_LABEL[source]}, ${a.jobs} open roles; tracked by its board because no company website was found`
    : `Auto-approved: ${recipe.method} board "${recipe.atsSlug}" found in ${SOURCE_LABEL[source]} (domain from ${a.how}), ${a.jobs} open roles`
  const fields = {
    name,
    website: boardOnly ? null : `https://${domain}`,
    status: 'active' as const,
    health: 'healthy' as const,
    region: q.region ?? 'unknown',
    ...(industry && !existing?.industry ? { industry } : {}),
    ...(a.jobs ? { is_tech: q.techShare >= TECH_LABEL_SHARE } : {}),
    review_reason: evidence,
    // The evaluation queue's hourly cap counts `evaluated_at`, and a burst of boards must not use it up.
    ...(boardOnly ? {} : { evaluated_at: now }),
    // For a company tracked by its board, this records when its website was last looked for (`resolvePlaceholderDomains`).
    // Nothing else reads it for them: the link scan skips companies with no site.
    ...(boardOnly ? { links_scanned_at: now } : {}),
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
      .upsert({ domain, discovered_from: source, ...fields }, { onConflict: 'domain', ignoreDuplicates: true })
      .select('id')
    if (error) throw error
    // Another worker claimed this domain first (two boards for one company).
    if (!data?.[0]) return reject(`Already tracked as ${domain}`)
    companyId = data[0].id
  }

  await saveDetection(db, companyId, { recipe, confidence: 0.9, jobsFound: a.jobs, careersUrl: null, evidence })
  // With no website to read a logo from, the one on the board is the only one, so take it now instead of waiting for the nightly job.
  if (boardOnly) await saveCompanyLogo(db, { id: companyId, domain, website: null, name }, { board: { method: recipe.method, ats_slug: recipe.atsSlug ?? null } }).catch(() => null)
  return { outcome: existing && !boardOnly ? 'attached' : 'active', reason: evidence }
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
  /** Workable and Workday boards left untouched because the host was throttling or blocking us. */
  skipped: number
  /** Boards due but not started because the run hit its limit or time budget. The next run takes them. */
  unstarted: number
}

/** Placeholder rows written recently enough that the board need not be looked at again. */
async function recentlyProbedBoards(db: ServiceClient, boards: Recipe[]): Promise<Set<string>> {
  const cutoff = Date.now() - REPROBE_AFTER_DAYS * 86_400_000
  const out = new Set<string>()
  for (const part of chunk(boards, 200)) {
    const { data, error } = await db.from('companies').select('domain, evaluated_at, review_reason').in('domain', part.map(placeholderDomain))
    if (error) throw error
    for (const row of data ?? []) {
      // Boards once turned down only for want of a company site are tracked by their board now, so they are due.
      if (row.review_reason === NO_WEBSITE_REASON) continue
      if (row.evaluated_at && Date.parse(row.evaluated_at) > cutoff) out.add(row.domain)
    }
  }
  return out
}

export interface BoardRunOptions {
  /** Boards to take on in one run; the rest wait for the next. Shuffled so a capped run doesn't always start at "a". */
  limit?: number
  concurrency?: number
  /** Stop starting new boards after this long, so a run fits its task's time limit. The rest waits for the next run. */
  maxMs?: number
  /** Skip the crawl and use these boards (another listing source, tests, replays). */
  boards?: Map<string, Recipe>
  /** Where `boards` came from. Defaults to Common Crawl. */
  source?: BoardSource
  crawl?: CrawlOptions
  /** Track boards whose company site can't be found by the board alone (the default). */
  boardOnly?: boolean
  /** Boards already scraped. Loaded from the database when not given. */
  knownBoards?: ReadonlySet<string>
  log?: Log
}

interface ProbeOptions {
  concurrency?: number
  maxMs?: number
  boardOnly: boolean
  source?: BoardSource
  log: Log
}

/**
 * Activates each board in turn and tallies the outcomes in `report`. Greenhouse/Ashby/Lever can run wide; Workable
 * throttles the whole IP, so it goes one at a time, and Workday turns away datacenter IPs; both stop if the refusals
 * keep coming. Stops starting boards after `maxMs`.
 */
async function probeBoards(db: ServiceClient, queue: Recipe[], report: BoardRunReport, options: ProbeOptions): Promise<void> {
  const { log } = options
  const rest = queue.filter((r) => r.method !== 'workable' && r.method !== 'workday')
  const workday = queue.filter((r) => r.method === 'workday')
  const workable = queue.filter((r) => r.method === 'workable')
  log(`boards: taking ${queue.length} (${rest.length} other, ${workday.length} workday, ${workable.length} workable)`)

  const started = Date.now()
  let done = 0
  const timedOut = () => !!(options.maxMs && Date.now() - started > options.maxMs)

  const probe = async (recipes: Recipe[], concurrency: number, stopOnThrottle: boolean) => {
    let streak = 0
    let throttled = false
    await mapLimit(recipes, concurrency, async (recipe) => {
      if (timedOut()) {
        report.unstarted += 1
        return
      }
      if (throttled) {
        report.skipped += 1
        return
      }
      try {
        const result = await activateBoard(db, recipe, { allowBoardOnly: options.boardOnly, source: options.source })
        report.probed += 1
        report[result.outcome] += 1
        if (stopOnThrottle && result.outcome === 'transient' && /HTTP (429|403)/.test(result.reason)) {
          streak += 1
          if (streak >= 8) {
            throttled = true
            log(`  ${recipe.method} still refusing after pacing; leaving the rest for later`)
          }
        } else streak = 0
      } catch (err) {
        report.transient += 1
        log(`  ${recipe.method}:${recipe.atsSlug} failed: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
      }
      if (++done % 50 === 0) log(`  ${done}/${queue.length} · active ${report.active} · attached ${report.attached} · rejected ${report.rejected} · transient ${report.transient}`)
    })
  }

  await probe(rest, options.concurrency ?? 8, false)
  // Workday is paced as one host however many tenants there are, so a few in flight is all that helps.
  await probe(workday, Math.min(options.concurrency ?? 8, 4), true)
  await probe(workable, 1, true)
}

const emptyReport = (found: number): BoardRunReport => ({ found, alreadyTracked: 0, recentlyProbed: 0, probed: 0, active: 0, attached: 0, rejected: 0, transient: 0, skipped: 0, unstarted: 0 })

export async function runBoardDiscovery(db: ServiceClient, options: BoardRunOptions = {}): Promise<BoardRunReport> {
  const log = options.log ?? noop
  const boards = options.boards ?? (await fetchCommonCrawlBoards({ ...options.crawl, log }))
  const report = emptyReport(boards.size)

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
  report.unstarted = due.length - queue.length
  log(`boards: ${boards.size} found, ${report.alreadyTracked} already tracked, ${report.recentlyProbed} probed recently, ${due.length} to do`)

  await probeBoards(db, queue, report, { concurrency: options.concurrency, maxMs: options.maxMs, boardOnly: options.boardOnly ?? true, source: options.source, log })
  log(`boards: ${JSON.stringify(report)}`)
  return report
}

// ---------------------------------------------------------------------------
// Boards that were turned down for want of a company site, and finding that site later
// ---------------------------------------------------------------------------

export interface ReviveOptions {
  limit?: number
  concurrency?: number
  maxMs?: number
  log?: Log
}

/**
 * Takes on the boards earlier runs turned down only because no company site could be found. They are real employers
 * with open roles, so each is read again and tracked by its board (or by its site, if it turns up now). A run takes a random
 * slice, so a board that keeps failing doesn't hold up the rest; boards that still can't be read stay for the next run.
 */
export async function reviveBoardOnly(db: ServiceClient, options: ReviveOptions = {}): Promise<BoardRunReport> {
  const log = options.log ?? noop
  const rows = await selectAll<{ discovery_hint: unknown }>((from, to) =>
    db
      .from('companies')
      .select('discovery_hint')
      .eq('status', 'rejected')
      .eq('review_reason', NO_WEBSITE_REASON)
      .like('domain', `%${PLACEHOLDER_SUFFIX}`)
      .order('id')
      .range(from, to),
  )
  const recipes = rows.map((r) => r.discovery_hint as Recipe | null).filter((r): r is Recipe => !!r && typeof r.method === 'string' && !!r.atsSlug)
  const queue = recipes
    .map((recipe) => ({ recipe, sort: Math.random() }))
    .sort((a, b) => a.sort - b.sort)
    .slice(0, options.limit ?? 400)
    .map((x) => x.recipe)
  const report = emptyReport(recipes.length)
  log(`revive: ${recipes.length} boards waiting, taking ${queue.length}`)
  await probeBoards(db, queue, report, { concurrency: options.concurrency ?? 6, maxMs: options.maxMs, boardOnly: true, log })
  log(`revive: ${JSON.stringify(report)}`)
  return report
}

export interface ResolveReport {
  checked: number
  resolved: number
  /** The site was found, but another company already has that domain. */
  taken: number
  stillUnknown: number
  /** The board couldn't be read this time. */
  unreadable: number
}

export interface ResolveOptions {
  /** Look again only at companies not checked for this many days (default 30). 0 checks them all. */
  staleDays?: number
  /** Only companies whose board is on one of these vendors. */
  methods?: readonly string[]
  limit?: number
  concurrency?: number
  maxMs?: number
  log?: Log
}

/**
 * Looks again for the website of companies tracked by their board alone (not more than once a month each) and moves
 * the company onto it when found, so it gets its logo and its place among the company's other data. Nothing else
 * about the company changes: its jobs, source and history stay attached.
 */
export async function resolvePlaceholderDomains(db: ServiceClient, options: ResolveOptions = {}): Promise<ResolveReport> {
  const log = options.log ?? noop
  const staleBefore = new Date(Date.now() - (options.staleDays ?? REPROBE_AFTER_DAYS) * 86_400_000).toISOString()
  let query = db
    .from('companies')
    .select(`id, name, domain, review_reason, company_sources${options.methods ? '!inner' : ''}(method, ats_slug, url, config)`)
    .eq('status', 'active')
    .like('domain', `%${PLACEHOLDER_SUFFIX}`)
    .or(`links_scanned_at.is.null,links_scanned_at.lt.${staleBefore}`)
  if (options.methods) query = query.in('company_sources.method', [...options.methods])
  const { data, error } = await query.order('links_scanned_at', { ascending: true, nullsFirst: true }).limit(options.limit ?? 300)
  if (error) throw error

  const report: ResolveReport = { checked: 0, resolved: 0, taken: 0, stillUnknown: 0, unreadable: 0 }
  const started = Date.now()
  const checkedAt = () => new Date().toISOString()

  await mapLimit(data ?? [], options.concurrency ?? 4, async (company) => {
    if (options.maxMs && Date.now() - started > options.maxMs) return
    const source = Array.isArray(company.company_sources) ? company.company_sources[0] : company.company_sources
    report.checked += 1
    // Whatever happens, this company isn't looked at again for a month.
    const done = (extra: Update<'companies'> = {}) => db.from('companies').update({ links_scanned_at: checkedAt(), ...extra }).eq('id', company.id)
    if (!source) return void (await done())

    const recipe: Recipe = { method: source.method as Recipe['method'], atsSlug: source.ats_slug, url: source.url, config: (source.config ?? {}) as Record<string, unknown> }
    let jobs: ExtractedJob[]
    let snapshot = ''
    try {
      const extracted = await runExtractor(recipe)
      snapshot = extracted.snapshot
      jobs = validateJobs(extracted.jobs).valid
    } catch {
      report.unreadable += 1
      return void (await done())
    }

    const reported = await boardName(recipe, snapshot)
    const found = await resolveBoardDomain(recipe, reported ?? company.name, !!reported, jobs)
    if (!found) {
      report.stillUnknown += 1
      return void (await done())
    }
    const { data: owner } = await db.from('companies').select('id').eq('domain', found.domain).maybeSingle()
    if (owner) {
      report.taken += 1
      return void (await done({ review_reason: `Website ${found.domain} (from ${found.how}) already belongs to another company; ${company.review_reason ?? ''}`.slice(0, 500) }))
    }
    const { error: updateError } = await db
      .from('companies')
      .update({
        domain: found.domain,
        website: `https://${found.domain}`,
        review_reason: `Website found later (${found.how}); ${company.review_reason ?? ''}`.slice(0, 500),
        // The link scan and the logo search start from the site, so let them see the company as new.
        links_scanned_at: null,
      })
      .eq('id', company.id)
    // Another worker took the domain between the check and the update.
    if (updateError) {
      report.taken += 1
      return void (await done())
    }
    report.resolved += 1
    log(`  ${company.domain} -> ${found.domain} (${found.how})`)
  })
  log(`placeholder domains: ${JSON.stringify(report)}`)
  return report
}
