import { findAtsFingerprints } from '../ats/fingerprint'
import { extractHtmlJobs, extractLinks } from '../extract/html'
import { extractJsonLdJobs } from '../extract/jsonld'
import { fetchHtml, mapLimit, type FetchResponse } from '../http'
import { rootDomain, sha256 } from '../text'
import { validateJobs } from '../validate'
import { crawlSitemaps, type SitemapCrawl } from './sitemaps'
import { dominantJobPrefix, listingScore } from './urls'

export const CAREERS_LINK = /career|jobs|join[-_ ]?(us|the[-_ ]team)?|hiring|work[-_ ]?(with|for|at)[-_ ]?us|open[-_ ]?(positions|roles)|vacanc|opportunit/i
/** Link text on a careers landing page that leads to the actual list of jobs. */
const LIST_LINK_TEXT = /\b(open (positions|roles|jobs)|(view|see|browse|explore|search) (all |our )?(open |current )?(jobs|roles|positions|openings|vacancies)|current (openings|vacancies)|all (jobs|roles|positions))\b/i
const COMMON_PATHS = ['/careers', '/jobs', '/company/careers', '/about/careers', '/join-us', '/careers/jobs']
const CAREER_SUBDOMAINS = ['careers', 'jobs']

const MAX_PAGES_FETCHED = 10
const MAX_HOP_PAGES = 4
const MAX_SITEMAP_LISTING_PAGES = 4

export type PageKind =
  /** A careers landing page that doesn't list jobs itself. */
  | 'careers_home'
  /** A page whose HTML or JSON-LD contains job postings. */
  | 'job_listing'
  /** A hosted ATS job board (Greenhouse, Lever, ...). */
  | 'ats_board'
  /** The section of the site that holds job detail pages, found through the sitemap. */
  | 'job_section'

export type PageSource = 'seed' | 'homepage' | 'sitemap' | 'subdomain' | 'common_path' | 'followed'

export interface DiscoveredPage {
  url: string
  kind: PageKind
  source: PageSource
  /** Jobs seen on the page, or job URLs under the section. Null when not applicable. */
  jobCount: number | null
}

export interface CareersSurface {
  origin: string
  home: FetchResponse | null
  /** Every careers-ish page that fetched successfully, best evidence first. Raw HTML for extraction. */
  fetched: FetchResponse[]
  /** What discovery learned about the site, for storage and for the scrape recipe. */
  pages: DiscoveredPage[]
  /** Null until `expandWithSitemap` runs. */
  sitemap: SitemapCrawl | null
  /** Path prefix shared by (nearly) all job URLs in the sitemap, e.g. "/careers/positions". */
  jobPathHint: string | null
  /** Notes for the detection report. */
  notes: string[]
}

export async function tryFetch(url: string, options: { timeoutMs?: number; retries?: number } = {}): Promise<FetchResponse | null> {
  try {
    const res = await fetchHtml(url, { allowHttpErrors: true, retries: options.retries ?? 1, timeoutMs: options.timeoutMs ?? 15_000 })
    if (res.status >= 400 || !/html|xml|text/i.test(res.contentType || 'text/html')) return null
    return res
  } catch {
    return null
  }
}

interface Candidate {
  url: string
  source: PageSource
  score: number
}

/** Candidate URLs, strongest evidence first. The same URL from several sources keeps its best score. */
function rank(parts: Candidate[]): Candidate[] {
  const best = new Map<string, Candidate>()
  for (const c of parts) {
    const key = c.url.replace(/#.*$/, '').replace(/\/$/, '')
    const prev = best.get(key)
    if (!prev || c.score > prev.score) best.set(key, c)
  }
  return [...best.values()].sort((a, b) => b.score - a.score)
}

/** Parses each fetched page once; the counts are used for classification and for deciding where to look next. */
class PageBook {
  private jobCounts = new Map<string, number>()

  constructor(readonly surface: CareersSurface) {}

  jobs(page: FetchResponse): number {
    let n = this.jobCounts.get(page.url)
    if (n === undefined) {
      const jsonLd = validateJobs(extractJsonLdJobs(page.body, page.url)).valid.length
      const html = validateJobs(extractHtmlJobs(page.body, page.url)).valid.length
      n = Math.max(jsonLd, html)
      this.jobCounts.set(page.url, n)
    }
    return n
  }

  has(url: string): boolean {
    return this.surface.fetched.some((p) => p.url === url)
  }

  /** Records a fetched page. Returns false for failures and duplicates. */
  add(res: FetchResponse | null, source: PageSource): boolean {
    if (!res || this.has(res.url)) return false
    const jobs = this.jobs(res)
    this.surface.fetched.push(res)
    this.surface.pages.push({
      url: res.url,
      kind: findAtsFingerprints(res.url).length ? 'ats_board' : jobs > 0 ? 'job_listing' : 'careers_home',
      source,
      jobCount: jobs,
    })
    return true
  }
}

const books = new WeakMap<CareersSurface, PageBook>()
const bookFor = (surface: CareersSurface) => {
  let book = books.get(surface)
  if (!book) books.set(surface, (book = new PageBook(surface)))
  return book
}

/**
 * Finds where a company's jobs live on its own site, without touching sitemaps: the homepage's
 * careers links, a dedicated careers subdomain, conventional paths, and one hop from any careers
 * landing page to the page that actually lists jobs. Never throws; a dead site returns an empty surface.
 */
export async function discoverCareersSurface(input: { domain: string; website?: string | null; careersUrl?: string | null }): Promise<CareersSurface> {
  const bareDomain = input.domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const fallbackOrigin = `https://${bareDomain}`
  const home = await tryFetch(input.website || fallbackOrigin)
  const origin = home ? new URL(home.url).origin : fallbackOrigin
  const surface: CareersSurface = { origin, home, fetched: [], pages: [], sitemap: null, jobPathHint: null, notes: [`homepage ${home ? home.status : 'unreachable'}`] }
  const book = bookFor(surface)
  const own = rootDomain(origin)

  const candidates: Candidate[] = []
  if (input.careersUrl) candidates.push({ url: input.careersUrl, source: 'seed', score: 1000 })
  if (home) {
    let n = 0
    for (const link of extractLinks(home.body, home.url)) {
      if (!CAREERS_LINK.test(link.url) && !CAREERS_LINK.test(link.text)) continue
      candidates.push({ url: link.url, source: 'homepage', score: 500 + listingScore(link.url) })
      if (++n >= 8) break
    }
  }
  // If the homepage didn't load, the conventional paths and subdomains on the same host won't either.
  if (home) for (const path of COMMON_PATHS) candidates.push({ url: `${origin}${path}`, source: 'common_path', score: 100 + listingScore(`${origin}${path}`) })

  // A careers subdomain often redirects straight to the ATS, which is the strongest signal there is.
  const onCareersHost = /^(careers|jobs)\./i.test(new URL(origin).hostname)
  const subdomains = home && own && !onCareersHost ? await mapLimit(CAREER_SUBDOMAINS, 2, (sub) => tryFetch(`https://${sub}.${own}`, { timeoutMs: 8_000, retries: 0 })) : []
  const homeHash = home ? sha256(home.body) : null
  for (const r of subdomains) {
    // A subdomain that serves the homepage again (wildcard DNS) is not a careers site.
    if (r.status === 'fulfilled' && r.value && sha256(r.value.body) !== homeHash) book.add(r.value, 'subdomain')
  }

  const ranked = rank(candidates).slice(0, MAX_PAGES_FETCHED)
  const results = await mapLimit(ranked, 4, (c) => tryFetch(c.url, { retries: 0, timeoutMs: 12_000 }))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') book.add(r.value, ranked[i].source)
  })
  surface.notes.push(`careers pages ${surface.fetched.length}/${ranked.length + subdomains.length}`)

  // One hop: a careers landing page often only links to "View open positions".
  const hopCandidates: Candidate[] = []
  for (const page of surface.fetched.filter((p) => book.jobs(p) < 3 && rootDomain(p.url) === own).slice(0, 3)) {
    for (const link of extractLinks(page.body, page.url)) {
      if (book.has(link.url) || rootDomain(link.url) !== own) continue
      const byText = LIST_LINK_TEXT.test(link.text)
      if (byText || listingScore(link.url) > 0) hopCandidates.push({ url: link.url, source: 'followed', score: (byText ? 300 : 0) + listingScore(link.url) })
    }
  }
  const hops = rank(hopCandidates).slice(0, MAX_HOP_PAGES)
  if (hops.length) {
    const hopResults = await mapLimit(hops, 4, (c) => tryFetch(c.url))
    for (const r of hopResults) if (r.status === 'fulfilled') book.add(r.value, 'followed')
    surface.notes.push(`followed ${hops.length} links from careers pages`)
  }
  return surface
}

/**
 * Reads the site's sitemaps (robots.txt first) to find careers pages the homepage didn't link to,
 * and the section of the site that holds job detail pages. Fetches a few of the listing pages it
 * finds and adds them to the surface. Run only when cheaper signals found nothing.
 */
export async function expandWithSitemap(surface: CareersSurface, options: { sitemapUrls?: string[] } = {}): Promise<CareersSurface> {
  const book = bookFor(surface)
  // A dedicated careers subdomain usually has its own sitemap, separate from the marketing site's.
  const origins = [...new Set([surface.origin, ...surface.fetched.map((p) => new URL(p.url).origin)])]
    .filter((o) => rootDomain(o) === rootDomain(surface.origin))
    .slice(0, 3)
  const crawls = (await Promise.all(origins.map((o) => crawlSitemaps(o, { sitemapUrls: o === surface.origin ? options.sitemapUrls : undefined }).catch(() => null)))).filter(
    (c): c is SitemapCrawl => !!c,
  )
  const sitemap = crawls.length ? mergeCrawls(crawls) : null
  surface.sitemap = sitemap
  if (!sitemap) return surface

  const fresh = sitemap.listingUrls.filter((u) => !book.has(u)).slice(0, MAX_SITEMAP_LISTING_PAGES)
  if (fresh.length) {
    const results = await mapLimit(fresh, 4, (url) => tryFetch(url))
    let added = 0
    for (const r of results) if (r.status === 'fulfilled' && book.add(r.value, 'sitemap')) added += 1
    surface.notes.push(`sitemap listing pages ${added}/${fresh.length}`)
  }

  if (sitemap.jobUrls.length) {
    const dominant = dominantJobPrefix(sitemap.jobUrls)
    surface.jobPathHint = dominant?.prefix ?? null
    const sample = surface.jobPathHint ? sitemap.jobUrls.find((u) => new URL(u).pathname.startsWith(surface.jobPathHint!)) : sitemap.jobUrls[0]
    if (sample) {
      surface.pages.push({
        url: `${new URL(sample).origin}${surface.jobPathHint ?? ''}`,
        kind: 'job_section',
        source: 'sitemap',
        jobCount: sitemap.jobUrls.length,
      })
    }
    surface.notes.push(
      `sitemap ${sitemap.jobUrls.length} job urls${surface.jobPathHint ? ` under ${surface.jobPathHint}` : ''} (${sitemap.filesRead.length} files${sitemap.truncated ? ', truncated' : ''})`,
    )
  } else {
    surface.notes.push(`sitemap ${sitemap.filesRead.length} files, no job urls`)
  }
  return surface
}

function mergeCrawls(crawls: SitemapCrawl[]): SitemapCrawl {
  const uniq = <T,>(items: T[]) => [...new Set(items)]
  return {
    entryPoints: uniq(crawls.flatMap((c) => c.entryPoints)),
    filesRead: uniq(crawls.flatMap((c) => c.filesRead)),
    jobUrls: uniq(crawls.flatMap((c) => c.jobUrls)),
    listingUrls: uniq(crawls.flatMap((c) => c.listingUrls)),
    totalUrls: crawls.reduce((n, c) => n + c.totalUrls, 0),
    truncated: crawls.some((c) => c.truncated),
  }
}

/** Pages whose HTML lists jobs, best first. */
export function listingPages(surface: CareersSurface): FetchResponse[] {
  const counts = new Map(surface.pages.map((p) => [p.url, p.jobCount ?? 0]))
  return surface.fetched.filter((p) => (counts.get(p.url) ?? 0) > 0).sort((a, b) => (counts.get(b.url) ?? 0) - (counts.get(a.url) ?? 0))
}
