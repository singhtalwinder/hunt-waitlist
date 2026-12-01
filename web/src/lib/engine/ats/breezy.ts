import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/** Breezy HR's public list has no descriptions; they are fetched from each job page when needed. */
export function parseBreezy(data: unknown): RawJob[] {
  return asArray(data).map((item) => {
    const j = asRecord(item)
    const locations = asArray(j.locations).length ? asArray(j.locations).map(asRecord) : [asRecord(j.location)]
    const remote = locations.some((l) => l.is_remote === true)
    return emptyJob({
      externalId: str(j.id),
      url: str(j.url),
      title: cleanText(j.name, 300),
      department: str(j.department),
      location: joinNonEmpty(locations.map((l) => str(l.name) ?? joinNonEmpty([l.city, asRecord(l.state).name, asRecord(l.country).name], ', ')), '; '),
      workplace: remote ? 'remote' : 'unknown',
      employmentType: str(asRecord(j.type).name),
      postedAt: toIsoDate(j.published_date),
      countryCodes: uniqueCodes(locations.map((l) => asRecord(l.country).id)),
    })
  })
}

export async function fetchBreezy(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://${encodeURIComponent(slug)}.breezy.hr/json`)
    if (!Array.isArray(data)) throw new ScrapeError('schema_invalid', 'Breezy response is not a job list')
    return { jobs: parseBreezy(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Breezy company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
