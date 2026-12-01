import { crawlSitemaps } from '../discovery/sitemaps'
import { fetchHtml, mapLimit } from '../http'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { extractJsonLdJobs } from './jsonld'

const MAX_JOB_PAGES = 150

/** "/jobs/senior-backend-engineer-4821" -> "Senior Backend Engineer" */
export function titleFromSlug(url: string): string | null {
  const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
  const words = decodeURIComponent(last)
    .replace(/\.[a-z]+$/i, '')
    .split(/[-_]+/)
    .filter((w) => w && !/^\d+$/.test(w) && !/^[0-9a-f]{8,}$/i.test(w))
  if (words.length < 2) return null
  return words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
}

export interface SitemapConfig {
  /** Only keep job URLs whose path contains this, e.g. "/careers/positions". */
  pathHint?: string
  /** Sitemaps found at detection time (robots.txt or conventional locations). Skips rediscovery. */
  sitemapUrls?: string[]
}

export function sitemapConfigFrom(config: Record<string, unknown>): SitemapConfig {
  return {
    pathHint: typeof config.pathHint === 'string' && config.pathHint ? config.pathHint : undefined,
    sitemapUrls: Array.isArray(config.sitemapUrls) ? config.sitemapUrls.filter((u): u is string => typeof u === 'string') : undefined,
  }
}

function matchesHint(url: string, pathHint?: string): boolean {
  if (!pathHint) return true
  try {
    return new URL(url).pathname.includes(pathHint)
  } catch {
    return false
  }
}

/** Finds job detail URLs in the site's sitemaps. */
export async function findSitemapJobUrls(origin: string, config: SitemapConfig = {}): Promise<{ urls: string[]; truncated: boolean }> {
  const crawl = await crawlSitemaps(origin, { sitemapUrls: config.sitemapUrls })
  return { urls: crawl.jobUrls.filter((u) => matchesHint(u, config.pathHint)), truncated: crawl.truncated }
}

/** Visits job pages found in the sitemap and reads their JobPosting JSON-LD. */
export async function fetchSitemapJobs(origin: string, config: SitemapConfig = {}): Promise<ExtractResult> {
  const { urls, truncated } = await findSitemapJobUrls(origin, config)
  const capped = urls.slice(0, MAX_JOB_PAGES)
  const settled = await mapLimit(capped, 4, async (url) => {
    const page = await fetchHtml(url, { retries: 1, timeoutMs: 20_000 })
    const [posting] = extractJsonLdJobs(page.body, page.url)
    return posting ? ({ ...posting, url: page.url } as RawJob) : null
  })
  const jobs: RawJob[] = []
  let failures = 0
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) jobs.push(s.value)
    else if (s.status === 'rejected') failures += 1
  }
  return {
    jobs: jobs.length ? jobs : capped.map((url) => emptyJob({ url, title: titleFromSlug(url) })),
    snapshot: capped.join('\n'),
    snapshotType: 'html',
    complete: urls.length <= MAX_JOB_PAGES && failures === 0 && !truncated,
  }
}
