import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/** BambooHR: `locationType` is "0" on-site, "1" remote, "2" hybrid. */
function workplaceOf(j: Record<string, unknown>): 'remote' | 'hybrid' | 'onsite' | 'unknown' {
  if (j.isRemote === true) return 'remote'
  const t = String(j.locationType ?? '')
  return t === '1' ? 'remote' : t === '2' ? 'hybrid' : t === '0' ? 'onsite' : 'unknown'
}

export function parseBamboo(data: unknown, slug: string): RawJob[] {
  return asArray(asRecord(data).result).map((item) => {
    const j = asRecord(item)
    const ats = asRecord(j.atsLocation)
    const loc = asRecord(j.location)
    const id = str(j.id)
    return emptyJob({
      externalId: id,
      url: id ? `https://${slug}.bamboohr.com/careers/${id}` : null,
      title: cleanText(j.jobOpeningName, 300),
      department: str(j.departmentLabel),
      location: joinNonEmpty([ats.city ?? loc.city, ats.state ?? ats.province ?? loc.state, ats.country], ', '),
      workplace: workplaceOf(j),
      employmentType: str(j.employmentStatusLabel),
      countryCodes: uniqueCodes([ats.country]),
    })
  })
}

export async function fetchBamboo(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://${encodeURIComponent(slug)}.bamboohr.com/careers/list`)
    if (!Array.isArray(asRecord(data).result)) throw new ScrapeError('schema_invalid', 'BambooHR response missing result array')
    return { jobs: parseBamboo(data, encodeURIComponent(slug)), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    // An unknown tenant redirects to bamboohr.com's marketing site, so it surfaces as HTML rather than a 404.
    if (err instanceof ScrapeError && (err.status === 404 || err.errorClass === 'schema_invalid')) {
      throw new ScrapeError('config', `BambooHR company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}

export async function describeBamboo(slug: string, id: string) {
  const { data } = await fetchJson(`https://${encodeURIComponent(slug)}.bamboohr.com/careers/${encodeURIComponent(id)}/detail`)
  const opening = asRecord(asRecord(asRecord(data).result).jobOpening)
  return { description: htmlToText(str(opening.description)), employmentType: str(opening.employmentStatusLabel) }
}
