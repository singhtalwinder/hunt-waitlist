import * as cheerio from 'cheerio'
import { fetchHtml, httpFetch, mapLimit } from '../http'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { extractJsonLdJobs } from './jsonld'

const JOB_URL = /\/(jobs?|careers?|positions?|openings?|vacanc(y|ies))\/[^/]+/i
const MAX_SITEMAPS = 5
const MAX_JOB_PAGES = 150

async function readSitemap(url: string): Promise<{ urls: string[]; children: string[] }> {
  const res = await httpFetch(url, { allowHttpErrors: true, retries: 1, timeoutMs: 20_000 })
  if (res.status !== 200 || !/<(urlset|sitemapindex)/i.test(res.body)) return { urls: [], children: [] }
  const $ = cheerio.load(res.body, { xml: true })
  return {
    urls: $('url > loc').map((_, el) => $(el).text().trim()).get(),
    children: $('sitemap > loc').map((_, el) => $(el).text().trim()).get(),
  }
}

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

/** Finds job detail URLs in the site's sitemaps. */
export async function findSitemapJobUrls(origin: string, pathHint?: string): Promise<string[]> {
  const queue = [`${origin}/sitemap.xml`]
  const visited = new Set<string>()
  const jobs = new Set<string>()
  while (queue.length && visited.size < MAX_SITEMAPS) {
    const next = queue.shift()!
    if (visited.has(next)) continue
    visited.add(next)
    const { urls, children } = await readSitemap(next)
    for (const u of urls) {
      if (JOB_URL.test(u) && (!pathHint || u.includes(pathHint))) jobs.add(u)
    }
    queue.push(...children.filter((c) => /job|career|position|sitemap/i.test(c)))
  }
  return [...jobs]
}

/** Visits job pages found in the sitemap and reads their JobPosting JSON-LD. */
export async function fetchSitemapJobs(origin: string, pathHint?: string): Promise<ExtractResult> {
  const urls = await findSitemapJobUrls(origin, pathHint)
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
    complete: urls.length <= MAX_JOB_PAGES && failures === 0,
  }
}
