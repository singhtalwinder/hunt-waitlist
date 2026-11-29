import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

export function parseWorkable(data: unknown): RawJob[] {
  return asArray(asRecord(data).jobs).map((item) => {
    const j = asRecord(item)
    const locations = asArray(j.locations).map(asRecord).filter((l) => l.hidden !== true)
    const locationText = locations.length
      ? joinNonEmpty(locations.map((l) => joinNonEmpty([l.city, l.region, l.country], ', ')))
      : joinNonEmpty([j.city, j.state, j.country], ', ')
    return emptyJob({
      externalId: str(j.shortcode),
      url: str(j.url) ?? str(j.shortlink),
      applyUrl: str(j.application_url),
      title: cleanText(j.title, 300),
      description: htmlToText(str(j.description)),
      department: str(j.department),
      location: locationText,
      workplace: j.telecommuting === true ? 'remote' : 'unknown',
      employmentType: str(j.employment_type),
      postedAt: toIsoDate(j.published_on ?? j.created_at),
      countryCodes: uniqueCodes([...locations.map((l) => l.countryCode ?? l.country), j.country]),
    })
  })
}

export async function fetchWorkable(slug: string): Promise<ExtractResult> {
  const url = `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(slug)}?details=true`
  try {
    const { data, raw } = await fetchJson(url)
    if (!Array.isArray(asRecord(data).jobs)) {
      throw new ScrapeError('schema_invalid', 'Workable response missing jobs array')
    }
    return { jobs: parseWorkable(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Workable account "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
