import { ScrapeError } from '../errors'
import { fetchJson, httpFetch } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, notModifiedResult, str, uniqueCodes } from './shared'

const API = 'https://boards-api.greenhouse.io/v1/boards'

export function parseGreenhouse(data: unknown): RawJob[] {
  return asArray(asRecord(data).jobs).map((item) => {
    const j = asRecord(item)
    const offices = asArray(j.offices).map(asRecord)
    const location = cleanText(asRecord(j.location).name)
    return emptyJob({
      externalId: str(j.id),
      url: str(j.absolute_url),
      title: cleanText(j.title, 300),
      description: htmlToText(str(j.content)),
      department: joinNonEmpty(asArray(j.departments).map((d) => asRecord(d).name)),
      location: location ?? joinNonEmpty(offices.map((o) => o.name)),
      postedAt: toIsoDate(j.first_published ?? j.updated_at),
      countryCodes: uniqueCodes(offices.map((o) => o.location ?? o.name)),
    })
  })
}

export async function fetchGreenhouse(slug: string, etag?: string): Promise<ExtractResult> {
  try {
    const res = await fetchJson(`${API}/${encodeURIComponent(slug)}/jobs?content=true`, { ifNoneMatch: etag })
    if (res.notModified) return notModifiedResult(res.etag)
    return { jobs: parseGreenhouse(res.data), snapshot: res.raw, snapshotType: 'json', complete: true, etag: res.etag }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Greenhouse board "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}

/** Returns the board's display name, or null if the board does not exist. */
export async function greenhouseBoardName(slug: string): Promise<string | null> {
  const res = await httpFetch(`${API}/${encodeURIComponent(slug)}`, { allowHttpErrors: true, retries: 1 })
  if (res.status !== 200) return null
  try {
    return str(asRecord(JSON.parse(res.body)).name)
  } catch {
    return null
  }
}
