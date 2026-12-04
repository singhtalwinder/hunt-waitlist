/**
 * Finding companies on regional job boards (Wantedly, Green), so discovery can add them. Not wired into any
 * schedule: call these from a discovery task (see the notes on each export).
 *
 * Both boards publish their company pages in public sitemaps that their robots.txt advertises, so nothing here
 * crawls search results or private paths:
 *  - Wantedly: https://www.wantedly.com/sitemaps/sitemap.xml.gz -> 33 gzipped files (~1.5 MB each, ~50k URLs).
 *    A company with open jobs has `/companies/{slug}/projects/{mid_career|newgrad|internship|part_time|freelance}` entries.
 *  - Green: https://www.green-japan.com/sitemap/jobs.xml -> every open job `/company/{id}/job/{jobId}`, so the
 *    company ids with their number of open jobs (3.8k companies / 27k jobs when checked).
 *
 * Results are capped per call and paged with a cursor, so one call never reads more than one sitemap file or
 * visits more than `limit` company pages.
 */
import { gunzipSync } from 'node:zlib'
import { boardKey } from './sources'
import type { SourceCandidate } from './sources'
import { parseSitemap } from './sitemaps'
import type { CandidateInput } from '../discover'
import { toScrapeError } from '../errors'
import { NOISE_DOMAINS, HOSTING_DOMAINS } from '../extract/html'
import { USER_AGENT } from '../http'
import { assertPublicUrl } from '../ssrf'
import { rootDomain } from '../text'
import type { Recipe } from '../types'
import { fetchWantedlyCompanyPage } from '../ats/wantedly'
import { assertRobotsAllows, isRobotsAllowed, pacedByHost, LOCAL_BOARD_MIN_INTERVAL_MS } from '../ats/polite'

export type Log = (message: string) => void
const noop: Log = () => undefined

const WANTEDLY_SITEMAP_INDEX = 'https://www.wantedly.com/sitemaps/sitemap.xml.gz'
const GREEN_JOBS_SITEMAP = 'https://www.green-japan.com/sitemap/jobs.xml'
const MAX_SITEMAP_BYTES = 30 * 1024 * 1024

export const DEFAULT_LIMIT = 200

// ---------------------------------------------------------------------------
// Pure parsers (tested against real sitemap excerpts)
// ---------------------------------------------------------------------------

const WANTEDLY_OPEN_CATEGORY = /^(?:mid_career|newgrad|internship|part_time|freelance)$/

/**
 * Slugs of Wantedly companies in one sitemap file. `openOnly` keeps those that list at least one open-job category
 * page (`/projects/mid_career`, …); a bare `/projects` page also exists for companies with nothing open.
 */
export function wantedlySlugsFromSitemap(xml: string, openOnly = true): string[] {
  const all = new Set<string>()
  const open = new Set<string>()
  for (const url of parseSitemap(xml).urls) {
    let path: string
    try {
      const u = new URL(url)
      if (!/^(?:www|sg)\.wantedly\.com$/i.test(u.hostname)) continue
      path = u.pathname
    } catch {
      continue
    }
    const m = path.match(/^\/companies\/([A-Za-z0-9_-]{1,100})\/projects(?:\/([a-z_]+))?\/?$/)
    if (!m) continue
    all.add(m[1])
    if (m[2] && WANTEDLY_OPEN_CATEGORY.test(m[2])) open.add(m[1])
  }
  return [...(openOnly ? open : all)]
}

/** Company ids on Green with their number of open jobs, in sitemap order. */
export function greenCompaniesFromJobsSitemap(xml: string): { id: string; jobs: number }[] {
  const counts = new Map<string, number>()
  for (const url of parseSitemap(xml).urls) {
    const m = url.match(/^https:\/\/(?:www\.)?green-japan\.com\/company\/(\d{1,9})\/job\/\d{1,9}\/?$/)
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1)
  }
  return [...counts].map(([id, jobs]) => ({ id, jobs }))
}

export function wantedlyRecipe(slug: string): Recipe {
  return { method: 'wantedly', atsSlug: slug, config: {} }
}

export function greenRecipe(companyId: string): Recipe {
  return { method: 'green', atsSlug: companyId, config: {} }
}

// ---------------------------------------------------------------------------
// Sitemap reading (one request per file, paced, gzip aware)
// ---------------------------------------------------------------------------

async function readSitemap(url: string): Promise<string> {
  await assertPublicUrl(url)
  return pacedByHost(new URL(url).host, LOCAL_BOARD_MIN_INTERVAL_MS, async () => {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml,text/xml,application/gzip,*/*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(60_000),
    })
    if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status} for ${new URL(url).host} sitemap`), { status: res.status })
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length > MAX_SITEMAP_BYTES) throw new Error('Sitemap too large')
    const gzipped = buffer[0] === 0x1f && buffer[1] === 0x8b
    return (gzipped ? gunzipSync(buffer, { maxOutputLength: MAX_SITEMAP_BYTES * 4 }) : buffer).toString('utf8')
  })
}

/** The last Wantedly shard read, so paging through one shard downloads it once. */
let wantedlyShardCache: { url: string; slugs: string[]; at: number } | null = null
let wantedlyIndexCache: { files: string[]; at: number } | null = null
const CACHE_MS = 30 * 60_000

async function wantedlyShardFiles(): Promise<string[]> {
  if (wantedlyIndexCache && Date.now() - wantedlyIndexCache.at < CACHE_MS) return wantedlyIndexCache.files
  await assertRobotsAllows(WANTEDLY_SITEMAP_INDEX)
  const files = parseSitemap(await readSitemap(WANTEDLY_SITEMAP_INDEX)).children
  wantedlyIndexCache = { files, at: Date.now() }
  return files
}

export interface WantedlyCursor {
  shard: number
  offset: number
}

export interface BoardPage<C> {
  /** Recipes keyed by `boardKey`, ready for `runBoardDiscovery(db, { boards })`. */
  boards: Map<string, Recipe>
  /** Where to continue, or null when the board is exhausted. */
  next: C | null
}

/**
 * One page of Wantedly companies that have open jobs, as board recipes. Walks the sitemap shards in order;
 * `cursor` picks up where the last call stopped. Reads at most one sitemap file (cached for 30 minutes).
 *
 * Do NOT feed these to `runBoardDiscovery`/`assessBoard` as they are: Wantedly job URLs (`/projects/{id}`) are not
 * recognised as a board, so `domainFromJobUrls` votes for `wantedly.com` as the company's own domain. Either use
 * `wantedlyCandidates` (takes the domain from the company's own page) or first add `wantedly.com` and
 * `green-japan.com` to `NOISE_DOMAINS` in `extract/html.ts`.
 */
export async function collectWantedlyBoards(options: { cursor?: WantedlyCursor; limit?: number } = {}): Promise<BoardPage<WantedlyCursor>> {
  const limit = Math.max(1, options.limit ?? DEFAULT_LIMIT)
  const files = await wantedlyShardFiles()
  let { shard, offset } = options.cursor ?? { shard: 0, offset: 0 }
  const boards = new Map<string, Recipe>()
  // Keep going past shards that yield nothing, but never read more than one file that does.
  while (shard < files.length) {
    const url = files[shard]
    let slugs: string[]
    if (wantedlyShardCache?.url === url && Date.now() - wantedlyShardCache.at < CACHE_MS) slugs = wantedlyShardCache.slugs
    else {
      slugs = wantedlySlugsFromSitemap(await readSitemap(url))
      wantedlyShardCache = { url, slugs, at: Date.now() }
    }
    for (const slug of slugs.slice(offset, offset + limit)) {
      const recipe = wantedlyRecipe(slug)
      boards.set(boardKey(recipe), recipe)
    }
    offset += limit
    if (offset >= slugs.length) {
      shard += 1
      offset = 0
    }
    if (boards.size) break
  }
  return { boards, next: shard < files.length ? { shard, offset } : null }
}

export interface GreenCursor {
  offset: number
}

/**
 * One page of Green companies with open jobs, as board recipes. Company ids that robots.txt disallows are left out.
 * `maxJobs` skips the very large boards (Green's biggest are staffing agencies posting hundreds of jobs for clients).
 *
 * Green's company pages carry no website, so `assessBoard` can only find a domain from the company name (a
 * Clearbit lookup that rarely works for Japanese names): expect most of these to be recorded as rejected. The
 * Green adapter pays off mainly for companies already tracked whose own careers page links to Green.
 */
export async function collectGreenBoards(options: { cursor?: GreenCursor; limit?: number; minJobs?: number; maxJobs?: number } = {}): Promise<BoardPage<GreenCursor>> {
  const limit = Math.max(1, options.limit ?? DEFAULT_LIMIT)
  await assertRobotsAllows(GREEN_JOBS_SITEMAP)
  const companies = greenCompaniesFromJobsSitemap(await readSitemap(GREEN_JOBS_SITEMAP)).filter(
    (c) => c.jobs >= (options.minJobs ?? 1) && (options.maxJobs === undefined || c.jobs <= options.maxJobs),
  )
  const boards = new Map<string, Recipe>()
  let offset = options.cursor?.offset ?? 0
  while (offset < companies.length && boards.size < limit) {
    const company = companies[offset]
    offset += 1
    if (!(await isRobotsAllowed(`https://www.green-japan.com/company/${company.id}`))) continue
    const recipe = greenRecipe(company.id)
    boards.set(boardKey(recipe), recipe)
  }
  return { boards, next: offset < companies.length ? { offset } : null }
}

// ---------------------------------------------------------------------------
// Candidates with the company's own domain (Wantedly only: its company pages carry the company's website)
// ---------------------------------------------------------------------------

export interface LocalBoardCandidate extends Omit<SourceCandidate, 'from'> {
  board: 'wantedly'
  /** Open jobs on the board right now. */
  jobs: number
}

/** The company's own site from what it entered on the board; null for social profiles, link hubs and the board itself. */
export function ownDomain(website: string | null | undefined): string | null {
  if (!website) return null
  const withScheme = /^https?:\/\//i.test(website.trim()) ? website.trim() : `https://${website.trim()}`
  const domain = rootDomain(withScheme)
  if (!domain || !/\.[a-z]{2,}$/i.test(domain)) return null
  if (NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain) || /(^|\.)wantedly\.com$/i.test(domain)) return null
  return domain
}

/**
 * Reads each Wantedly company page (one paced request each) and returns a candidate for those that have open jobs.
 * Companies that no longer exist are skipped; a block (HTTP 403/429) stops the run and is rethrown.
 */
export async function wantedlyCandidates(slugs: string[], options: { log?: Log } = {}): Promise<LocalBoardCandidate[]> {
  const log = options.log ?? noop
  const out: LocalBoardCandidate[] = []
  for (const slug of slugs) {
    try {
      const { company, jobs } = await fetchWantedlyCompanyPage(slug)
      if (!jobs.length) continue
      const domain = ownDomain(company.website)
      out.push({
        board: 'wantedly',
        name: company.name ?? slug,
        domain,
        ...(domain ? { website: `https://${domain}` } : {}),
        hint: wantedlyRecipe(company.slug),
        region: 'other',
        jobs: jobs.length,
      })
    } catch (err) {
      const e = toScrapeError(err)
      if (e.errorClass === 'blocked') throw e
      log(`wantedly ${slug}: ${e.message}`)
    }
  }
  return out
}

/**
 * Candidates that have a domain, as the `addCandidates` input of `discover.ts`. `from` has to be a value the
 * `companies.discovered_from` check accepts; none of the existing ones is specific to a local board.
 */
export function toCandidateInput(candidate: LocalBoardCandidate, from: CandidateInput['from']): CandidateInput | null {
  if (!candidate.domain) return null
  return {
    domain: candidate.domain,
    name: candidate.name,
    website: candidate.website,
    hint: candidate.hint,
    region: candidate.region === 'unknown' ? 'unknown' : candidate.region,
    from,
  }
}
