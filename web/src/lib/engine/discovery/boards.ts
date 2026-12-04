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
]

export const BOARD_METHODS = BOARD_HOSTS.map((h) => h.method)
/** The original Common Crawl pass: US-centric vendors that already fill most of the index. */
export const CORE_BOARD_METHODS = ['greenhouse', 'lever', 'ashby', 'workable'] as const satisfies readonly AtsMethod[]
/** Vendors used heavily in Europe and the UK. Mined on a separate schedule. */
export const EUROPE_BOARD_METHODS = ['personio', 'teamtailor', 'recruitee', 'smartrecruiters', 'pinpoint'] as const satisfies readonly AtsMethod[]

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

/**
 * Domains the job descriptions link to or write out ("Learn more at www.acme.com.hk"), most-mentioned first. A company
 * names its own site in its postings whatever its country suffix is, which makes this far better evidence than a
 * guessed suffix. Vendor, social, hosting and noise domains are skipped. A domain has to appear in more than one job
 * unless the board has a single job. Each is only a lead: the site still has to vouch for the board.
 */
export function domainsFromDescriptions(jobs: { description: string | null }[], max = 3): string[] {
  const jobsWith = new Map<string, number>()
  let withText = 0
  for (const job of jobs) {
    if (!job.description) continue
    withText += 1
    const seen = new Set<string>()
    for (const m of job.description.matchAll(/(?:https?:\/\/|href=["']|\bwww\.)([a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s"'<>)]*)?)/gi)) {
      const url = m[0].replace(/^href=["']/i, '')
      const full = /^https?:/i.test(url) ? url : `https://${url}`
      if (findAtsFingerprints(full).length) continue
      const domain = rootDomain(full)
      if (!domain || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain) || !/\.[a-z]{2,}$/i.test(domain)) continue
      seen.add(domain)
    }
    for (const d of seen) jobsWith.set(d, (jobsWith.get(d) ?? 0) + 1)
  }
  const need = withText <= 1 ? 1 : 2
  return [...jobsWith]
    .filter(([, n]) => n >= need)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([d]) => d)
}

/** Where a company may list a profile instead of a site of its own. Never the company's domain. */
const NOT_A_COMPANY_SITE = /(^|\.)(linkedin|facebook|instagram|twitter|x|tiktok|youtube|linktr|linktree|wa|github|medium)\.(com|ee|me|co)$/i

/**
 * The website Ashby holds for a customer, the one the customer entered themselves. Authoritative, so it is used as is.
 * Null for any other vendor, or when Ashby doesn't know one.
 */
export async function vendorWebsite(recipe: Recipe): Promise<string | null> {
  if (recipe.method !== 'ashby' || !recipe.atsSlug) return null
  try {
    const { data } = await fetchJson<{ data?: { organization?: { publicWebsite?: unknown } | null } }>(
      'https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiOrganizationFromHostedJobsPageName',
      {
        body: {
          operationName: 'ApiOrganizationFromHostedJobsPageName',
          variables: { organizationHostedJobsPageName: recipe.atsSlug, searchContext: 'JobBoard' },
          query:
            'query ApiOrganizationFromHostedJobsPageName($organizationHostedJobsPageName: String!, $searchContext: OrganizationSearchContext) { organization: organizationFromHostedJobsPageName(organizationHostedJobsPageName: $organizationHostedJobsPageName, searchContext: $searchContext) { publicWebsite } }',
        },
        retries: 0,
        timeoutMs: 10_000,
      },
    )
    const site = data.data?.organization?.publicWebsite
    const domain = typeof site === 'string' ? rootDomain(site) : null
    // NOISE_DOMAINS (tools every site links to, like notion.com) is for links found on pages. This one is declared by the company itself.
    return domain && !NOT_A_COMPANY_SITE.test(domain) && !HOSTING_DOMAINS.test(domain) ? domain : null
  } catch {
    return null
  }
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

async function resolveBoardDomain(recipe: Recipe, name: string, hasRealName: boolean, jobs: ExtractedJob[]): Promise<{ domain: string; how: string } | null> {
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
  let snapshot = ''
  try {
    const extracted = await runExtractor(recipe)
    snapshot = extracted.snapshot
    jobs = validateJobs(extracted.jobs).valid
  } catch (err) {
    const e = toScrapeError(err)
    // A timeout or 5xx says nothing about the board: leave it unrecorded so the next run tries again.
    if (!GONE.has(e.errorClass)) return { kind: 'transient', reason: e.message.slice(0, 120) }
    return { kind: 'rejected', reason: `Board not found (${e.errorClass})` }
  }

  const q = qualifyJobs(jobs)
  // A board with no openings right now is kept: the scrape gate makes watching it nearly free.
  if (jobs.length && !isInMarket(q)) return { kind: 'rejected', reason: `None of the ${jobs.length} roles has a usable location` }

  const reported = await boardName(recipe, snapshot)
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
  /** Workable boards left untouched because the host was throttling. */
  skipped: number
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
  const report: BoardRunReport = { found: boards.size, alreadyTracked: 0, recentlyProbed: 0, probed: 0, active: 0, attached: 0, rejected: 0, transient: 0, skipped: 0 }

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
  const rest = queue.filter((r) => r.method !== 'workable')
  const workable = queue.filter((r) => r.method === 'workable')
  log(`boards: ${boards.size} found, ${report.alreadyTracked} already tracked, ${report.recentlyProbed} probed recently, ${due.length} to do, taking ${queue.length} (${rest.length} other, ${workable.length} workable)`)

  const started = Date.now()
  let done = 0
  const timedOut = () => !!(options.maxMs && Date.now() - started > options.maxMs)

  const probe = async (recipes: Recipe[], concurrency: number, stopOnThrottle: boolean) => {
    let streak = 0
    let throttled = false
    await mapLimit(recipes, concurrency, async (recipe) => {
      if (timedOut() || throttled) {
        report.skipped += 1
        return
      }
      try {
        const result = await activateBoard(db, recipe)
        report.probed += 1
        report[result.outcome] += 1
        if (stopOnThrottle && result.outcome === 'transient' && /HTTP 429/.test(result.reason)) {
          streak += 1
          if (streak >= 8) {
            throttled = true
            log(`  ${recipe.method} still 429 after pacing; leaving the rest for later`)
          }
        } else streak = 0
      } catch (err) {
        report.transient += 1
        log(`  ${recipe.method}:${recipe.atsSlug} failed: ${String((err as Error)?.message ?? err).slice(0, 120)}`)
      }
      if (++done % 50 === 0) log(`  ${done}/${queue.length} · active ${report.active} · attached ${report.attached} · rejected ${report.rejected} · transient ${report.transient}`)
    })
  }

  // Greenhouse/Ashby/Lever can run wide. Workable throttles the whole IP, so one-at-a-time, and stop if it stays 429.
  await probe(rest, options.concurrency ?? 8, false)
  await probe(workable, 1, true)
  log(`boards: ${JSON.stringify(report)}`)
  return report
}
