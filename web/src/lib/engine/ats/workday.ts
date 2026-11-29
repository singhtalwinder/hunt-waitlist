import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, str, workplaceFrom } from './shared'

const PAGE = 20
const MAX_PAGES = 60
/** Workday blocks client IPs that page too quickly. */
const PAGE_DELAY_MS = 400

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
    const site = segments.find((s) => !/^[a-z]{2}-[A-Z]{2}$/.test(s) && s !== 'wday' && s !== 'cxs')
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

export async function fetchWorkday(cfg: WorkdayConfig): Promise<ExtractResult> {
  const endpoint = `https://${cfg.host}/wday/cxs/${cfg.tenant}/${cfg.site}/jobs`
  const jobs: RawJob[] = []
  const raws: string[] = []
  let total = Infinity
  let page = 0
  while (page < MAX_PAGES && page * PAGE < total) {
    if (page > 0) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS))
    const { data, raw } = await fetchJson(endpoint, {
      body: { appliedFacets: {}, limit: PAGE, offset: page * PAGE, searchText: '' },
    })
    raws.push(raw)
    const body = asRecord(data)
    if (page === 0) total = Number(body.total ?? 0)
    const pageJobs = parseWorkdayPage(cfg, data)
    jobs.push(...pageJobs)
    if (pageJobs.length < PAGE) break
    page += 1
  }
  return {
    jobs,
    snapshot: raws.join('\n'),
    snapshotType: 'json',
    // Workday caps reported totals at 2000, so a full page run to the cap is never "complete".
    complete: page < MAX_PAGES && jobs.length < 2000,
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
