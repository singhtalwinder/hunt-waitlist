import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, str, workplaceFrom } from './shared'

const PAGE = 20

export interface WorkdayConfig {
  host: string
  tenant: string
  site: string
}

/** Parses a myworkdayjobs.com careers URL into its API coordinates. */
export function parseWorkdayUrl(input: string): WorkdayConfig | null {
  try {
    const u = new URL(input)
    const m = u.hostname.match(/^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/i)
    if (!m) return null
    const segments = u.pathname.split('/').filter(Boolean)
    // The API's own paths name the tenant before the site: `/wday/cxs/{tenant}/{site}/jobs`.
    const site = segments[0] === 'wday' && segments[1] === 'cxs' ? segments[3] : segments.find((s) => !/^[a-z]{2}-[A-Z]{2}$/.test(s) && s !== 'wday' && s !== 'cxs')
    if (!site) return null
    return { host: u.hostname.toLowerCase(), tenant: m[1].toLowerCase(), site }
  } catch {
    return null
  }
}

export function workdayConfigFrom(config: Record<string, unknown>, url?: string | null): WorkdayConfig {
  const host = str(config.host)
  const tenant = str(config.tenant)
  const site = str(config.site)
  if (host && tenant && site) return { host, tenant, site }
  const parsed = url ? parseWorkdayUrl(url) : null
  if (parsed) return parsed
  throw new ScrapeError('config', 'Workday recipe needs host, tenant and site')
}

/** Workday only gives relative dates ("Posted 3 Days Ago"). */
function postedOnToIso(value: unknown): string | null {
  const v = String(value ?? '').toLowerCase()
  const now = Date.now()
  if (v.includes('today')) return new Date(now).toISOString()
  if (v.includes('yesterday')) return new Date(now - 864e5).toISOString()
  const m = v.match(/(\d+)\+?\s+days?/)
  if (m) return new Date(now - Number(m[1]) * 864e5).toISOString()
  return null
}

export function parseWorkdayPage(cfg: WorkdayConfig, data: unknown): RawJob[] {
  return asArray(asRecord(data).jobPostings).map((item) => {
    const j = asRecord(item)
    const path = str(j.externalPath)
    const location = cleanText(j.locationsText)
    return emptyJob({
      externalId: str(asArray(j.bulletFields)[0]) ?? path,
      url: path ? `https://${cfg.host}/${cfg.site}${path}` : null,
      title: cleanText(j.title, 300),
      location,
      workplace: workplaceFrom(location),
      postedAt: postedOnToIso(j.postedOn),
    })
  })
}

type Applied = Record<string, string[]>

interface FacetGroup {
  param: string
  values: { id: string; count: number }[]
}

/** Flattens Workday's (sometimes nested) facet tree into filterable groups. */
export function facetGroups(facets: unknown): FacetGroup[] {
  const groups: FacetGroup[] = []
  const walk = (list: unknown) => {
    for (const item of asArray(list)) {
      const f = asRecord(item)
      const param = str(f.facetParameter)
      const values = asArray(f.values).map(asRecord)
      if (values.some((v) => Array.isArray(v.values))) {
        walk(values)
        continue
      }
      if (!param) continue
      const leaf = values
        .map((v) => ({ id: str(v.id), count: Number(v.count ?? 0) }))
        .filter((v): v is { id: string; count: number } => !!v.id)
      if (leaf.length) groups.push({ param, values: leaf })
    }
  }
  walk(facets)
  return groups
}

/** Workday refuses to page past ~2000 results for one query, so big boards are split by facet. */
const WINDOW = 2000
const MAX_SPLIT_DEPTH = 3

/** Thrown inside a crawl that has used its request budget; the jobs read so far are kept. */
class RequestBudgetSpent extends Error {}

/**
 * `maxRequests` bounds the crawl for callers that only need a sample (judging a company, proving a recipe): a large
 * employer's full crawl is hundreds of paced requests. The result then says it is not complete.
 */
export async function fetchWorkday(cfg: WorkdayConfig, options: { maxRequests?: number } = {}): Promise<ExtractResult> {
  const endpoint = `https://${cfg.host}/wday/cxs/${cfg.tenant}/${cfg.site}/jobs`
  const raws: string[] = []
  const seen = new Map<string, RawJob>()
  let requests = 0

  const request = async (applied: Applied, offset: number) => {
    if (options.maxRequests !== undefined && requests >= options.maxRequests) throw new RequestBudgetSpent()
    requests += 1
    const { data, raw } = await fetchJson(endpoint, {
      body: { appliedFacets: applied, limit: PAGE, offset, searchText: '' },
      // A sampling caller (evaluation) would rather record "could not read it now" than hold a queue for minutes.
      ...(options.maxRequests !== undefined ? { maxRateLimitRetries: 0 } : {}),
    })
    raws.push(raw)
    return data
  }

  /** Returns true when this slice (and everything beneath it) was read in full. */
  const crawl = async (applied: Applied, depth: number): Promise<{ complete: boolean; total: number }> => {
    let total = Infinity
    let fetched = 0
    let facets: unknown = null
    for (let offset = 0; offset < total; offset += PAGE) {
      const data = await request(applied, offset)
      const body = asRecord(data)
      if (offset === 0) {
        total = Number(body.total ?? 0)
        facets = body.facets
      }
      const page = parseWorkdayPage(cfg, data)
      for (const job of page) seen.set(String(job.externalId ?? job.url ?? seen.size), job)
      fetched += page.length
      if (page.length < PAGE) break
    }
    const exhausted = fetched >= total && total < WINDOW
    if (exhausted) return { complete: true, total }

    const used = new Set(Object.keys(applied))
    const group = facetGroups(facets)
      .filter((g) => !used.has(g.param) && g.values.length > 1)
      .sort((a, b) => b.values.length - a.values.length)[0]
    if (!group || depth >= MAX_SPLIT_DEPTH) return { complete: false, total }

    let complete = true
    let covered = 0
    for (const value of group.values) {
      const child = await crawl({ ...applied, [group.param]: [value.id] }, depth + 1)
      complete &&= child.complete
      covered += child.total
    }
    // If the slices do not add up to the whole, some jobs sit outside every facet value.
    return { complete: complete && covered >= total, total }
  }

  const { complete } = await crawl({}, 0).catch((err) => {
    if (err instanceof RequestBudgetSpent && seen.size) return { complete: false, total: seen.size }
    throw err
  })
  return {
    jobs: [...seen.values()],
    snapshot: raws.join('\n').slice(0, 2_000_000),
    snapshotType: 'json',
    complete,
  }
}

export async function describeWorkday(cfg: WorkdayConfig, jobUrl: string) {
  const path = new URL(jobUrl).pathname.replace(`/${cfg.site}`, '')
  const { data } = await fetchJson(`https://${cfg.host}/wday/cxs/${cfg.tenant}/${cfg.site}${path}`)
  const info = asRecord(asRecord(data).jobPostingInfo)
  const country = asRecord(asRecord(info.jobRequisitionLocation).country)
  return {
    description: htmlToText(str(info.jobDescription)),
    employmentType: str(info.timeType),
    countryCode: str(country.alpha2Code),
    workplace: workplaceFrom(info.remoteType ?? info.location),
  }
}
