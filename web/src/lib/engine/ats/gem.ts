import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/** Gem (jobs.gem.com): the public job-board API lists every post with its full description. */
export function parseGem(data: unknown): RawJob[] {
  return asArray(data).map((item) => {
    const j = asRecord(item)
    const offices = asArray(j.offices).map(asRecord)
    const places = offices.length ? offices.map((o) => asRecord(o.location).name ?? o.name) : [asRecord(j.location).name]
    const type = String(j.location_type ?? '').toLowerCase()
    return emptyJob({
      externalId: str(j.id),
      url: str(j.absolute_url),
      title: cleanText(j.title, 300),
      description: htmlToText(str(j.content)),
      department: str(asRecord(asArray(j.departments)[0]).name),
      location: joinNonEmpty(places),
      workplace: type === 'remote' ? 'remote' : type === 'hybrid' ? 'hybrid' : type === 'in_office' || type === 'onsite' ? 'onsite' : 'unknown',
      employmentType: str(j.employment_type),
      postedAt: toIsoDate(j.first_published_at ?? j.created_at),
      countryCodes: uniqueCodes(places.map((p) => String(p ?? '').split(',').pop()?.trim())),
    })
  })
}

export async function fetchGem(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://api.gem.com/job_board/v0/${encodeURIComponent(slug)}/job_posts/`)
    if (!Array.isArray(data)) throw new ScrapeError('schema_invalid', 'Gem response is not a job list')
    return { jobs: parseGem(data), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && (err.status === 404 || err.errorClass === 'schema_invalid')) {
      throw new ScrapeError('config', `Gem board "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
