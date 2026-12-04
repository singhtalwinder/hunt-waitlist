import { gunzipSync } from 'node:zlib'
import { httpFetch, USER_AGENT } from '../http'
import { assertPublicUrl } from '../ssrf'
import { decodeEntities, rootDomain } from '../text'
import { isJobDetailUrl, listingScore } from './urls'

const DEFAULT_SITEMAPS = ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml', '/wp-sitemap.xml', '/sitemaps.xml']
const MAX_FILE_BYTES = 30 * 1024 * 1024
const JOBISH = /job|career|position|vacanc|opening|opportunit|hiring|recruit|talent|join/i

export interface SitemapCrawl {
  /** Entry-point sitemaps that exist (from robots.txt, or the conventional locations). */
  entryPoints: string[]
  /** Every sitemap file actually read. */
  filesRead: string[]
  /** Job detail URLs on the site's own domain. */
  jobUrls: string[]
  /** Careers landing / job-list pages, best first. */
  listingUrls: string[]
  totalUrls: number
  /** True when the file budget ran out before every sitemap was read. */
  truncated: boolean
}

export interface CrawlOptions {
  /** Skip discovery and start from these sitemaps (e.g. ones a previous detection found). */
  sitemapUrls?: string[]
  maxFiles?: number
  maxJobUrls?: number
}

/** Reads a sitemap file, transparently handling .gz. Returns null when it is missing or not XML. */
async function readSitemapText(url: string): Promise<string | null> {
  try {
    await assertPublicUrl(url)
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/xml,text/xml,application/gzip,*/*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(25_000),
    })
    if (res.status !== 200) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    if (buffer.length > MAX_FILE_BYTES) return null
    const gzipped = buffer[0] === 0x1f && buffer[1] === 0x8b
    const text = (gzipped ? gunzipSync(buffer, { maxOutputLength: MAX_FILE_BYTES * 3 }) : buffer).toString('utf8')
    return /<(urlset|sitemapindex)[\s>]/i.test(text) ? text : null
  } catch {
    return null
  }
}

const LOC = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi

export function parseSitemap(xml: string): { urls: string[]; children: string[] } {
  const isIndex = /<sitemapindex[\s>]/i.test(xml)
  const locs = [...xml.matchAll(LOC)].map((m) => decodeEntities(m[1]))
  return isIndex ? { urls: [], children: locs } : { urls: locs, children: [] }
}

/** `Sitemap:` lines from robots.txt, restricted to the site's own domain. */
export function sitemapsFromRobots(robots: string, origin: string): string[] {
  const own = rootDomain(origin)
  const out: string[] = []
  for (const line of robots.split(/\r?\n/)) {
    const m = line.match(/^\s*sitemap\s*:\s*(\S+)/i)
    if (!m) continue
    try {
      const url = new URL(m[1], origin).toString()
      if (rootDomain(url) === own) out.push(url)
    } catch {
      // ignore malformed lines
    }
  }
  return [...new Set(out)]
}

/** Where a site says its sitemaps live: robots.txt first, then the conventional filenames. */
export async function findSitemapEntryPoints(origin: string): Promise<string[]> {
  const robots = await httpFetch(`${origin}/robots.txt`, { allowHttpErrors: true, retries: 0, timeoutMs: 10_000 }).catch(() => null)
  const declared = robots && robots.status === 200 && !/<html/i.test(robots.body.slice(0, 500)) ? sitemapsFromRobots(robots.body, origin) : []
  if (declared.length) return declared.slice(0, 8)

  const checks = await Promise.all(
    DEFAULT_SITEMAPS.map(async (path) => ((await readSitemapText(`${origin}${path}`)) ? `${origin}${path}` : null)),
  )
  return checks.filter((u): u is string => !!u)
}

/**
 * Walks a site's sitemap tree, spending the file budget on sitemaps whose names suggest jobs first,
 * and sorts every URL into job detail pages and careers listing pages.
 */
export async function crawlSitemaps(origin: string, options: CrawlOptions = {}): Promise<SitemapCrawl> {
  const maxFiles = options.maxFiles ?? 15
  const maxJobUrls = options.maxJobUrls ?? 5000
  const own = rootDomain(origin)
  const entryPoints = options.sitemapUrls?.length ? options.sitemapUrls : await findSitemapEntryPoints(origin)

  const queue: { url: string; depth: number }[] = entryPoints.map((url) => ({ url, depth: 0 }))
  const seen = new Set<string>()
  const filesRead: string[] = []
  const jobs = new Set<string>()
  const listings = new Map<string, number>()
  let totalUrls = 0
  let truncated = false

  while (queue.length) {
    if (filesRead.length >= maxFiles) {
      truncated = true
      break
    }
    // Job-looking sitemaps jump the queue; ties keep discovery order.
    queue.sort((a, b) => Number(JOBISH.test(b.url)) - Number(JOBISH.test(a.url)) || a.depth - b.depth)
    const { url, depth } = queue.shift()!
    if (seen.has(url)) continue
    seen.add(url)

    const xml = await readSitemapText(url)
    if (!xml) continue
    filesRead.push(url)
    const { urls, children } = parseSitemap(xml)

    for (const u of urls) {
      totalUrls += 1
      if (rootDomain(u) !== own) continue
      const score = listingScore(u)
      if (score > 0) listings.set(u, score)
      else if (isJobDetailUrl(u) && jobs.size < maxJobUrls) jobs.add(u)
    }
    if (depth < 3) for (const child of children) if (!seen.has(child)) queue.push({ url: child, depth: depth + 1 })
  }

  return {
    entryPoints,
    filesRead,
    jobUrls: [...jobs],
    listingUrls: [...listings.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u),
    totalUrls,
    truncated,
  }
}
