import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { pacedByHost } from './polite'
import { asArray, asRecord, joinNonEmpty, str } from './shared'

/**
 * Apple's careers site (jobs.apple.com). Its search page calls a JSON API that returns every posting worldwide, 20 a
 * page, newest first. Apple publishes no robots.txt for the host. The listing carries a short summary only, so the
 * full description is read from the posting's own details call.
 *
 * `format` is required: without it the API answers with an empty result instead of an error.
 *
 * `totalRecords` counts rows, and a posting open in several places is one row per place (6,615 rows were 5,244 postings),
 * so the count can't say when the list is complete. The end of the list can: the page after the last one is empty. The
 * rows of one posting are merged into a single job that lists every place.
 */
const ORIGIN = 'https://jobs.apple.com'
const MIN_GAP_MS = 250
const MAX_PAGES = 800
const FORMAT = { longDate: 'MMMM D, YYYY', mediumDate: 'MMM D, YYYY' }

const iso3to2: Record<string, string> = {
  USA: 'US', GBR: 'GB', DEU: 'DE', FRA: 'FR', ESP: 'ES', ITA: 'IT', NLD: 'NL', BEL: 'BE', CHE: 'CH', AUT: 'AT', IRL: 'IE',
  SWE: 'SE', DNK: 'DK', NOR: 'NO', FIN: 'FI', POL: 'PL', PRT: 'PT', CZE: 'CZ', HUN: 'HU', ROU: 'RO', GRC: 'GR', LUX: 'LU',
  CAN: 'CA', MEX: 'MX', BRA: 'BR', ARG: 'AR', COL: 'CO', CHL: 'CL', AUS: 'AU', NZL: 'NZ', JPN: 'JP', KOR: 'KR', CHN: 'CN',
  HKG: 'HK', TWN: 'TW', MAC: 'MO', SGP: 'SG', IND: 'IN', MYS: 'MY', THA: 'TH', VNM: 'VN', IDN: 'ID', PHL: 'PH', ARE: 'AE',
  SAU: 'SA', ISR: 'IL', TUR: 'TR', EGY: 'EG', ZAF: 'ZA', QAT: 'QA', KWT: 'KW', BHR: 'BH', OMN: 'OM', PAK: 'PK', LKA: 'LK',
}

/** `iso-country-CHN` -> `CN`. Unknown countries are dropped rather than guessed. */
function countryOf(location: Record<string, unknown>): string | null {
  const code = str(location.countryID)?.replace(/^iso-country-/, '')
  return code ? iso3to2[code.toUpperCase()] ?? null : null
}

function placeName(location: Record<string, unknown>): string | null {
  const parts = [location.city, location.stateProvince, location.countryName].map(str).filter((p): p is string => !!p)
  return parts.length ? parts.join(', ') : str(location.name)
}

export function parseApplePage(data: unknown): { jobs: RawJob[]; total: number } {
  const res = asRecord(asRecord(data).res)
  const jobs = asArray(res.searchResults).flatMap((item) => {
    const j = asRecord(item)
    const id = str(j.positionId)
    const title = cleanText(j.postingTitle, 300)
    if (!id || !title) return []
    const locations = asArray(j.locations).map(asRecord)
    const slug = str(j.transformedPostingTitle)
    return [
      emptyJob({
        externalId: id,
        url: `${ORIGIN}/en-us/details/${id}${slug ? `/${slug}` : ''}`,
        title,
        department: str(asRecord(j.team).teamName),
        location: joinNonEmpty(locations.map(placeName)),
        workplace: j.homeOffice === true ? 'remote' : 'unknown',
        postedAt: toIsoDate(j.postDateInGMT),
        countryCodes: [...new Set(locations.map(countryOf).filter((c): c is string => !!c))],
      }),
    ]
  })
  return { jobs, total: Number(res.totalRecords ?? 0) }
}

const call = <T>(fn: () => Promise<T>) => pacedByHost('jobs.apple.com', MIN_GAP_MS, fn)
const headers = { Origin: ORIGIN, Referer: `${ORIGIN}/en-us/search` }

export async function fetchApple(): Promise<ExtractResult> {
  const byId = new Map<string, RawJob>()
  const raws: string[] = []
  let reachedEnd = false
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const { data, raw } = await call(() => fetchJson(`${ORIGIN}/api/v1/search`, { body: { query: '', filters: {}, page, locale: 'en-us', sort: 'newest', format: FORMAT }, headers }))
    if (!Array.isArray(asRecord(asRecord(data).res).searchResults)) throw new ScrapeError('schema_invalid', 'Apple response missing searchResults')
    if (page <= 3) raws.push(raw)
    const { jobs } = parseApplePage(data)
    if (!jobs.length) {
      // The API answers 200 with nothing when it dislikes a request, so an empty first page is a failure, not "no jobs".
      if (page === 1) throw new ScrapeError('schema_invalid', 'Apple search returned no postings')
      reachedEnd = true
      break
    }
    for (const job of jobs) {
      const id = String(job.externalId)
      const earlier = byId.get(id)
      if (!earlier) {
        byId.set(id, job)
        continue
      }
      earlier.location = joinNonEmpty([earlier.location, job.location])
      earlier.countryCodes = [...new Set([...(earlier.countryCodes as string[]), ...(job.countryCodes as string[])])]
    }
  }
  return { jobs: [...byId.values()], snapshot: raws.join('\n').slice(0, 2_000_000), snapshotType: 'json', complete: reachedEnd }
}

export async function describeApple(jobUrl: string) {
  const id = jobUrl.match(/\/details\/(\d+)/)?.[1]
  if (!id) return null
  const { data } = await call(() => fetchJson(`${ORIGIN}/api/v1/jobDetails/${id}?locale=en-us`, { headers }))
  const d = asRecord(asRecord(data).res)
  const sections = [
    ['', d.jobSummary],
    ['Description', d.description],
    ['Minimum qualifications', d.minimumQualifications],
    ['Preferred qualifications', d.preferredQualifications],
  ]
    .map(([heading, body]) => {
      const text = htmlToText(str(body)) ?? str(body)
      return text ? `${heading ? `${heading}\n` : ''}${text}` : null
    })
    .filter((s): s is string => !!s)
  return {
    description: sections.length ? sections.join('\n\n').slice(0, 20_000) : null,
    workplace: d.homeOffice === true ? ('remote' as const) : ('unknown' as const),
  }
}
