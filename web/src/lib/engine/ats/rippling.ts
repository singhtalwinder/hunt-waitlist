import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str } from './shared'

/**
 * Rippling (ats.rippling.com): the board API lists one row per job *and location*, so a job open in three
 * cities comes back three times with the same uuid. Rows are merged into one job with all its locations.
 * Descriptions are not in the list; they are fetched per job.
 */
export function parseRippling(data: unknown): RawJob[] {
  const byId = new Map<string, { row: Record<string, unknown>; places: string[] }>()
  for (const item of asArray(data)) {
    const row = asRecord(item)
    const id = str(row.uuid)
    if (!id) continue
    const place = str(asRecord(row.workLocation).label)
    const seen = byId.get(id)
    if (seen) {
      if (place) seen.places.push(place)
    } else byId.set(id, { row, places: place ? [place] : [] })
  }
  return [...byId.entries()].map(([id, { row, places }]) =>
    emptyJob({
      externalId: id,
      url: str(row.url),
      title: cleanText(row.name, 300),
      department: str(asRecord(row.department).label),
      location: joinNonEmpty(places),
      workplace: places.length && places.every((p) => /^remote\b/i.test(p)) ? 'remote' : 'unknown',
    }),
  )
}

const api = (slug: string) => `https://api.rippling.com/platform/api/ats/v1/board/${encodeURIComponent(slug)}/jobs`

export async function fetchRippling(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(api(slug))
    if (!Array.isArray(data)) throw new ScrapeError('schema_invalid', 'Rippling response is not a job list')
    return { jobs: parseRippling(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && (err.status === 404 || err.errorClass === 'schema_invalid')) {
      throw new ScrapeError('config', `Rippling board "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}

export async function describeRippling(slug: string, id: string) {
  const { data } = await fetchJson(`${api(slug)}/${encodeURIComponent(id)}`)
  const d = asRecord(asRecord(data).description)
  const description = [d.company, d.role].map((v) => htmlToText(str(v))).filter(Boolean).join('\n\n')
  return { description: description || null, employmentType: str(asRecord(asRecord(data).employmentType).label) }
}
