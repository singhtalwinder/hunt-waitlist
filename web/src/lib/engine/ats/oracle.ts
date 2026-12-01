import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes, workplaceFrom } from './shared'

/**
 * Oracle Recruiting Cloud (the "Candidate Experience" sites at *.fa.<region>.oraclecloud.com).
 * Large banks, retailers, hospitals and manufacturers run on it, so it is one of the biggest
 * non-software sources of jobs.
 */
export interface OracleConfig {
  host: string
  site: string
  lang: string
}

/** Oracle returns at most 200 per page. */
const PAGE = 200
const PAGE_DELAY_MS = 250

const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.oraclecloud\.com$/i

/** Parses a Candidate Experience URL into its API coordinates. */
export function parseOracleUrl(input: string): OracleConfig | null {
  try {
    const u = new URL(input)
    if (!HOST_RE.test(u.hostname)) return null
    const m = u.pathname.match(/\/hcmUI\/CandidateExperience\/([a-zA-Z-]+)\/sites\/([A-Za-z0-9_]+)/)
    return m ? { host: u.hostname.toLowerCase(), lang: m[1], site: m[2] } : null
  } catch {
    return null
  }
}

export function oracleConfigFrom(config: Record<string, unknown>, url?: string | null): OracleConfig {
  const host = str(config.host)
  const site = str(config.site)
  if (host && site && HOST_RE.test(host)) return { host: host.toLowerCase(), site, lang: str(config.lang) ?? 'en' }
  const parsed = url ? parseOracleUrl(url) : null
  if (parsed) return parsed
  throw new ScrapeError('config', 'Oracle recruiting recipe needs host and site')
}

const jobUrl = (cfg: OracleConfig, id: string) => `https://${cfg.host}/hcmUI/CandidateExperience/${cfg.lang}/sites/${cfg.site}/job/${id}`
const api = (cfg: OracleConfig, resource: string) => `https://${cfg.host}/hcmRestApi/resources/latest/${resource}`

export function parseOraclePage(cfg: OracleConfig, data: unknown): { jobs: RawJob[]; total: number } {
  const search = asRecord(asArray(asRecord(data).items)[0])
  const jobs = asArray(search.requisitionList).map((item) => {
    const j = asRecord(item)
    const id = str(j.Id)
    const secondary = asArray(j.secondaryLocations).map((l) => str(asRecord(l).Name))
    return emptyJob({
      externalId: id,
      url: id ? jobUrl(cfg, id) : null,
      title: cleanText(j.Title, 300),
      department: str(j.JobFamily) ?? str(j.JobFunction),
      location: joinNonEmpty([j.PrimaryLocation, ...secondary]),
      workplace: workplaceFrom(j.WorkplaceType ?? j.WorkplaceTypeCode),
      employmentType: str(j.JobSchedule) ?? str(j.ContractType),
      postedAt: toIsoDate(j.PostedDate),
      countryCodes: uniqueCodes([j.PrimaryLocationCountry]),
    })
  })
  return { jobs, total: Number(search.TotalJobsCount ?? 0) }
}

export async function fetchOracle(cfg: OracleConfig): Promise<ExtractResult> {
  const jobs: RawJob[] = []
  const raws: string[] = []
  let total = Infinity
  let page = 0
  try {
    while (page * PAGE < total) {
      if (page > 0) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS))
      const finder = `findReqs;siteNumber=${cfg.site},limit=${PAGE},offset=${page * PAGE},sortBy=POSTING_DATES_DESC`
      const { data, raw } = await fetchJson(
        `${api(cfg, 'recruitingCEJobRequisitions')}?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`,
      )
      if (!Array.isArray(asRecord(asArray(asRecord(data).items)[0]).requisitionList)) {
        throw new ScrapeError('schema_invalid', 'Oracle recruiting response missing requisitionList')
      }
      raws.push(raw)
      const parsed = parseOraclePage(cfg, data)
      if (page === 0) total = parsed.total
      jobs.push(...parsed.jobs)
      if (parsed.jobs.length < PAGE) break
      page += 1
    }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404 && page === 0) {
      throw new ScrapeError('config', `Oracle recruiting site "${cfg.site}" not found on ${cfg.host}`, { status: 404 })
    }
    throw err
  }
  return {
    jobs,
    snapshot: raws.join('\n').slice(0, 2_000_000),
    snapshotType: 'json',
    complete: true,
  }
}

export async function describeOracle(cfg: OracleConfig, jobPageUrl: string) {
  const id = jobPageUrl.match(/\/job\/(\d+)/)?.[1]
  if (!id) return null
  const finder = `ById;Id="${id}",siteNumber=${cfg.site}`
  const { data } = await fetchJson(`${api(cfg, 'recruitingCEJobRequisitionDetails')}?expand=all&onlyData=true&finder=${encodeURIComponent(finder)}`)
  const d = asRecord(asArray(asRecord(data).items)[0])
  const description = [d.ExternalDescriptionStr, d.ExternalResponsibilitiesStr, d.ExternalQualificationsStr]
    .map((part) => htmlToText(str(part)))
    .filter(Boolean)
    .join('\n\n')
  return {
    description: description || htmlToText(str(d.ShortDescriptionStr)),
    employmentType: str(d.JobSchedule),
    countryCode: str(d.PrimaryLocationCountry),
    workplace: workplaceFrom(d.WorkplaceType),
  }
}
