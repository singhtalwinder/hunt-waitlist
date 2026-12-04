/**
 * Green (green-japan.com), a Japanese IT job board. It has no public API (`/api/v2` is disallowed by robots.txt),
 * but every company page `/company/{id}` is server-rendered with the company's full job list in the Next.js
 * `__NEXT_DATA__` blob, and robots.txt allows those pages (a handful of company ids are individually disallowed;
 * `politeFetch` checks robots.txt on every request, so those are refused).
 *
 *  - listing:  GET /company/{id}                 -> props.pageProps.clientJobOffers (complete, one page)
 *  - detail:   GET /company/{id}/job/{jobId}     -> props.pageProps.jobOffer (full description sections)
 */
import { ScrapeError } from '../errors'
import { cleanText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { politeFetch } from './polite'
import { asArray, asRecord, joinNonEmpty, str, type Json } from './shared'

export const GREEN_ORIGIN = 'https://www.green-japan.com'

/** `/company/{id}` and `/company/{id}/job/{jobId}` on green-japan.com. Anything else on the host is not a company page. */
export function parseGreenUrl(url: string): { companyId: string; jobId: string | null } | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.hostname !== 'www.green-japan.com' && u.hostname !== 'green-japan.com') return null
  const m = u.pathname.match(/^\/company\/(\d{1,9})(?:\/job\/(\d{1,9}))?\/?$/)
  return m ? { companyId: m[1], jobId: m[2] ?? null } : null
}

export function greenJobUrl(companyId: string, jobId: string): string {
  return `${GREEN_ORIGIN}/company/${companyId}/job/${jobId}`
}

/** The Next.js page data of a Green page, or null when the layout is not what we expect. */
export function greenPageProps(html: string): Json | null {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
  if (!m) return null
  try {
    return asRecord(asRecord(asRecord(JSON.parse(m[1])).props).pageProps)
  } catch {
    return null
  }
}

/** Salaries are listed in units of 万円 (10,000 yen) per year; 0 means "not listed". */
function yen(manYen: unknown): number | null {
  const n = Number(manYen)
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10_000) : null
}

const FULL_REMOTE = /フルリモート|完全リモート|full[- ]?remote/i

export function parseGreenCompany(html: string, expectedId?: string): { name: string | null; jobs: RawJob[] } {
  const props = greenPageProps(html)
  if (!props || !Array.isArray(props.clientJobOffers)) {
    throw new ScrapeError('schema_invalid', 'Green company page has no job data (layout changed?)')
  }
  const client = asRecord(props.client)
  const companyId = str(client.id) ?? expectedId
  if (!companyId) throw new ScrapeError('schema_invalid', 'Green company page has no company id')
  const jobs = asArray(props.clientJobOffers).map((item) => {
    const j = asRecord(item)
    const id = str(j.id)
    const min = yen(j.minSalary)
    const max = yen(j.maxSalary)
    const title = cleanText(j.name, 300) ?? cleanText(j.title, 300)
    const jobTypes = asArray(j.jobTypes).map(asRecord)
    return emptyJob({
      externalId: id,
      url: id ? greenJobUrl(companyId, id) : null,
      title,
      department: cleanText(joinNonEmpty(jobTypes.map((t) => t.name), ' / '), 300),
      location: joinNonEmpty(asArray(j.areaNames), ', '),
      // The flag means "remote work is possible" (the job page of a flagged job says hybrid); only wording says fully remote.
      workplace: FULL_REMOTE.test(`${j.name ?? ''} ${j.title ?? ''}`) ? 'remote' : j.remoteWorkingFlg === true ? 'hybrid' : 'unknown',
      salaryMin: min,
      salaryMax: max,
      salaryCurrency: min || max ? 'JPY' : null,
      countryCodes: ['JP'],
    })
  })
  return { name: str(client.fullName), jobs }
}

export async function fetchGreen(companyId: string): Promise<ExtractResult> {
  if (!/^\d{1,9}$/.test(companyId)) throw new ScrapeError('config', `Green company id "${companyId}" is not numeric`)
  const url = `${GREEN_ORIGIN}/company/${companyId}`
  const res = await politeFetch(url, { retries: 1 }).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `Green company ${companyId} not found`, { status: 404 })
    throw err
  })
  const { jobs, name } = parseGreenCompany(res.body, companyId)
  return { jobs, snapshot: JSON.stringify({ name, jobs }), snapshotType: 'json', complete: true, finalUrl: res.url }
}

const EMPLOYMENT: Record<string, string> = {
  正社員: 'Full-time',
  契約社員: 'Contract',
  業務委託: 'Contract',
  派遣社員: 'Contract',
  アルバイト: 'Part-time',
  パート: 'Part-time',
  インターン: 'Internship',
}

const SECTIONS: [key: string, label: string][] = [
  ['detail', '仕事内容'],
  ['qualification', '応募条件'],
  ['background', '募集背景'],
  ['department', '配属部署'],
  ['acquisition', 'この仕事で得られるもの'],
  ['salaryDetail', '給与'],
  ['address', '勤務地'],
  ['holiday', '休日・休暇'],
  ['welfare', '待遇・福利厚生'],
  ['process', '選考プロセス'],
]

/** Plain-text description of one Green job page, or null for a page that is not an open job. */
export function parseGreenJob(html: string): {
  description: string | null
  location: string | null
  employmentType: string | null
  countryCode: string
  workplace: 'remote' | 'hybrid' | 'unknown'
} | null {
  const offer = asRecord(greenPageProps(html)?.jobOffer)
  if (!str(offer.id)) return null
  const blocks = SECTIONS.map(([key, label]) => {
    const text = cleanTextBlock(offer[key])
    return text ? `${label}\n${text}` : null
  }).filter((b): b is string => !!b)
  const features = asArray(offer.features).map((f) => str(asRecord(f).name) ?? '')
  const status = str(asRecord(offer.status).name)
  const employment = str(offer.employmentStatusName)
  return {
    description: blocks.length && (!status || status === 'オープン') ? blocks.join('\n\n') : null,
    location: joinNonEmpty(asArray(offer.areas).map((a) => asRecord(a).name), ', '),
    employmentType: employment ? EMPLOYMENT[employment] ?? null : null,
    countryCode: 'JP',
    workplace: features.some((f) => FULL_REMOTE.test(f)) ? 'remote' : features.some((f) => /リモート/.test(f)) ? 'hybrid' : 'unknown',
  }
}

/** Free text from the API: normalise newlines but keep paragraph breaks. */
function cleanTextBlock(value: unknown): string | null {
  const s = str(value)
  if (!s) return null
  return s.replace(/\r\n?/g, '\n').replace(/[ \t\u00a0]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() || null
}

export async function describeGreen(jobUrl: string) {
  const parsed = parseGreenUrl(jobUrl)
  if (!parsed?.jobId) throw new ScrapeError('config', `Not a Green job URL: ${jobUrl}`)
  const res = await politeFetch(greenJobUrl(parsed.companyId, parsed.jobId), { retries: 1 })
  return parseGreenJob(res.body)
}
