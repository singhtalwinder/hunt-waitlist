import { ScrapeError } from '../errors'
import { httpFetch } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { pacedByHost } from './polite'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes, workplaceFrom } from './shared'

/**
 * Eightfold's "PCSX" careers sites. Large employers run them on their own hostname (NVIDIA at jobs.nvidia.com,
 * Microsoft at apply.careers.microsoft.com, Netflix, Starbucks and others), and each exposes the same public search
 * API its own page calls. The `domain` parameter names the employer on the platform; it is usually the company's domain.
 *
 * The sites' robots.txt allows `/api/pcsx` explicitly. A page holds 10 jobs, so a big employer is a few hundred
 * requests: the crawl is paced and reads every page or fails.
 */
export interface EightfoldConfig {
  host: string
  domain: string
}

const PAGE = 10
/** Eightfold answers 429 to a faster crawl (150ms apart failed within a few dozen pages; 500ms held). */
const MIN_GAP_MS = 500
const RATE_LIMIT_WAIT_MS = 3_000
const RATE_LIMIT_RETRIES = 6
/** A safety stop; the biggest sites hold a few thousand jobs. */
const MAX_PAGES = 1500

const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i
const DOMAIN_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i

export function eightfoldConfigFrom(config: Record<string, unknown>, slug?: string | null): EightfoldConfig {
  const host = str(config.host)
  const domain = str(config.domain) ?? str(slug)
  if (!host || !domain || !HOST_RE.test(host) || !DOMAIN_RE.test(domain)) throw new ScrapeError('config', 'Eightfold recipe needs host and domain')
  return { host: host.toLowerCase(), domain: domain.toLowerCase() }
}

const api = (cfg: EightfoldConfig, path: string, params: Record<string, string | number>) =>
  `https://${cfg.host}/api/pcsx/${path}?${new URLSearchParams({ domain: cfg.domain, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })}`

/** Place names end with the ISO country ("Ra'anana, Center District, IL"); the plain `locations` lead with the country name instead. */
function countriesOf(standardized: unknown[]): string[] {
  return uniqueCodes(standardized.map((place) => String(place ?? '').split(',').pop()?.trim()))
}

export function parseEightfoldPage(cfg: EightfoldConfig, data: unknown): { jobs: RawJob[]; total: number } {
  const body = asRecord(asRecord(data).data)
  const jobs = asArray(body.positions).flatMap((item) => {
    const p = asRecord(item)
    const path = str(p.positionUrl)
    const title = cleanText(p.name, 300)
    if (!path || !title) return []
    const standardized = asArray(p.standardizedLocations)
    return [
      emptyJob({
        externalId: str(p.displayJobId) ?? str(p.atsJobId) ?? str(p.id),
        url: path.startsWith('http') ? path : `https://${cfg.host}${path}`,
        title,
        department: str(p.department),
        location: joinNonEmpty(asArray(p.locations).length ? asArray(p.locations) : standardized),
        workplace: workplaceFrom(p.workLocationOption),
        postedAt: toIsoDate(p.postedTs) ?? toIsoDate(p.creationTs),
        countryCodes: countriesOf(standardized),
      }),
    ]
  })
  return { jobs, total: Number(body.count ?? 0) }
}

/** One session per host. Without its cookies a host (Microsoft's) answers about a third of requests with 429; with them, almost none. */
const sessions = new Map<string, Map<string, string>>()

function sessionFor(host: string): Map<string, string> {
  let jar = sessions.get(host)
  if (!jar) {
    jar = new Map()
    sessions.set(host, jar)
  }
  return jar
}

/**
 * One call. Every call to a host (listing pages and job details alike) shares one pace and one session, and a rate limit
 * is waited out a few times before giving up: a crawl is hundreds of calls, and one 429 shouldn't lose it.
 */
async function getJson(cfg: EightfoldConfig, url: string): Promise<{ data: unknown; raw: string }> {
  const jar = sessionFor(cfg.host)
  for (let attempt = 0; ; attempt += 1) {
    try {
      const res = await pacedByHost(cfg.host, MIN_GAP_MS, () =>
        httpFetch(url, { headers: { Accept: 'application/json', ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') } : {}) } }),
      )
      for (const line of res.setCookie ?? []) {
        const [pair] = line.split(';')
        const eq = pair.indexOf('=')
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
      }
      try {
        return { data: JSON.parse(res.body), raw: res.body }
      } catch (err) {
        throw new ScrapeError('schema_invalid', `Expected JSON from ${cfg.host}`, { cause: err })
      }
    } catch (err) {
      if (!(err instanceof ScrapeError) || err.status !== 429 || attempt >= RATE_LIMIT_RETRIES) throw err
      await new Promise((r) => setTimeout(r, RATE_LIMIT_WAIT_MS * (attempt + 1)))
    }
  }
}

/** A crawl that read at least this share of the site's own count, to the end, is complete. The count includes a few repeats. */
const COMPLETE_SHARE = 0.99

export async function fetchEightfold(cfg: EightfoldConfig): Promise<ExtractResult> {
  const jobs: RawJob[] = []
  const raws: string[] = []
  const seen = new Set<string>()
  let total = Infinity
  let reachedEnd = false
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let data: unknown
    let raw: string
    try {
      ;({ data, raw } = await getJson(cfg, api(cfg, 'search', { query: '', start: page * PAGE, sort_by: 'timestamp' })))
    } catch (err) {
      if (err instanceof ScrapeError && err.status === 404 && page === 0) throw new ScrapeError('config', `Eightfold site ${cfg.host} not found`, { status: 404 })
      throw err
    }
    if (!Array.isArray(asRecord(asRecord(data).data).positions)) throw new ScrapeError('schema_invalid', 'Eightfold response missing positions')
    if (page < 3) raws.push(raw)
    const parsed = parseEightfoldPage(cfg, data)
    if (page === 0) total = parsed.total
    // An empty page is the end of the list.
    if (!parsed.jobs.length) {
      reachedEnd = true
      break
    }
    for (const job of parsed.jobs) {
      const key = String(job.url)
      if (seen.has(key)) continue
      seen.add(key)
      jobs.push(job)
    }
  }
  return {
    jobs,
    snapshot: raws.join('\n').slice(0, 2_000_000),
    snapshotType: 'json',
    // Nothing may be delisted on a list that stopped early or came up short of the site's own count.
    complete: reachedEnd && Number.isFinite(total) && jobs.length >= total * COMPLETE_SHARE,
  }
}

export async function describeEightfold(cfg: EightfoldConfig, jobUrl: string) {
  const id = jobUrl.match(/\/job\/(\d+)/)?.[1]
  if (!id) return null
  const { data } = await getJson(cfg, api(cfg, 'position_details', { position_id: id, hl: 'en' }))
  const d = asRecord(asRecord(data).data)
  return {
    description: htmlToText(str(d.jobDescription)),
    workplace: workplaceFrom(d.workLocationOption),
  }
}
