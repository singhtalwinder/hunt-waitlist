import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/** HiBob (`{company}.careers.hibob.com`): `/api/job-ad` lists every ad with its description, if sent the company id. */
export function parseHibob(data: unknown, slug: string): RawJob[] {
  return asArray(asRecord(data).jobAdDetails).map((item) => {
    const j = asRecord(item)
    const id = str(j.id)
    const workspace = String(j.workspaceType ?? j.workspaceTypeId ?? '').toLowerCase()
    return emptyJob({
      externalId: id,
      url: id ? `https://${slug}.careers.hibob.com/jobs/${id}` : null,
      title: cleanText(j.title, 300),
      description: htmlToText(str(j.description)),
      department: str(j.department),
      location: joinNonEmpty([j.site, j.country], ', '),
      workplace: workspace.includes('remote') ? 'remote' : workspace.includes('hybrid') ? 'hybrid' : workspace.includes('on_site') || workspace.includes('onsite') ? 'onsite' : 'unknown',
      employmentType: str(j.employmentType),
      countryCodes: uniqueCodes([j.country]),
    })
  })
}

export async function fetchHibob(slug: string): Promise<ExtractResult> {
  try {
    const { data, raw } = await fetchJson(`https://${encodeURIComponent(slug)}.careers.hibob.com/api/job-ad`, {
      headers: { companyidentifier: slug },
    })
    if (!Array.isArray(asRecord(data).jobAdDetails)) throw new ScrapeError('schema_invalid', 'HiBob response missing jobAdDetails')
    return { jobs: parseHibob(data, encodeURIComponent(slug)), snapshot: raw, snapshotType: 'json', complete: true }
  } catch (err) {
    if (err instanceof ScrapeError && (err.status === 404 || err.errorClass === 'schema_invalid')) {
      throw new ScrapeError('config', `HiBob company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
