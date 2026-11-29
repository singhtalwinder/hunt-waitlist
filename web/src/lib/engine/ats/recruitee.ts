import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate, toInt } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

export function parseRecruitee(data: unknown): RawJob[] {
  return asArray(asRecord(data).offers)
    .map(asRecord)
    .filter((o) => !o.status || o.status === 'published')
    .map((o) => {
      const locations = asArray(o.locations).map(asRecord)
      const salary = asRecord(o.salary)
      const yearly = str(salary.period) === 'year'
      const description = [htmlToText(str(o.description)), htmlToText(str(o.requirements))]
        .filter(Boolean)
        .join('\n\n')
      return emptyJob({
        externalId: str(o.id),
        url: str(o.careers_url),
        applyUrl: str(o.careers_apply_url),
        title: cleanText(o.title, 300),
        description: description || null,
        department: str(o.department),
        location: locations.length
          ? joinNonEmpty(locations.map((l) => joinNonEmpty([l.city, l.country], ', ')))
          : str(o.location),
        workplace: o.remote === true ? 'remote' : o.hybrid === true ? 'hybrid' : o.on_site === true ? 'onsite' : 'unknown',
        employmentType: str(o.employment_type_code),
        postedAt: toIsoDate(String(o.published_at ?? '').replace(' UTC', 'Z').replace(' ', 'T')),
        salaryMin: yearly ? toInt(salary.min) : null,
        salaryMax: yearly ? toInt(salary.max) : null,
        salaryCurrency: str(salary.currency),
        countryCodes: uniqueCodes([...locations.map((l) => l.country_code), o.country_code]),
      })
    })
}

export async function fetchRecruitee(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://${encodeURIComponent(slug)}.recruitee.com/api/offers/`)
    if (!Array.isArray(asRecord(data).offers)) {
      throw new ScrapeError('schema_invalid', 'Recruitee response missing offers array')
    }
    return { jobs: parseRecruitee(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Recruitee company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
