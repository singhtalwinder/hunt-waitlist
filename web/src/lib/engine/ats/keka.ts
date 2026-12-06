import { ScrapeError } from '../errors'
import { fetchHtml, fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/**
 * Keka Hire (`{company}.keka.com/careers`). The careers page is an empty shell that loads its content with
 * JavaScript, but the openings, with their descriptions, are one JSON call away. That call is keyed by the
 * organisation's GUID, which only appears in the shell's asset paths (`/ats/documents/{guid}/…`), not the subdomain.
 * Unknown organisations get `200 []`, so the GUID must come from the page, never be guessed.
 */
const ORG_ID = /\/ats\/documents\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\//i

/** Keka's "keep me in mind" postings are not jobs, so they would show up in a digest as an opening. */
const TALENT_POOL = /^(future|general)\s+(open\s+)?(roles?|openings?|applications?)$/i

export function parseKeka(data: unknown, slug: string): RawJob[] {
  return asArray(data).flatMap((item): RawJob[] => {
    const j = asRecord(item)
    const id = str(j.id)
    const title = cleanText(j.title, 300)
    if (!id || !title || TALENT_POOL.test(title)) return []
    const places = asArray(j.jobLocations).map(asRecord)
    return [
      emptyJob({
        externalId: id,
        url: `https://${slug}.keka.com/careers/jobdetails/${id}`,
        title,
        description: htmlToText(str(j.description)),
        department: str(j.departmentName),
        // A remote opening is a location named "Remote" (with the hiring country as its state/country).
        location: joinNonEmpty(places.map((p) => joinNonEmpty([p.city, p.state, p.countryName], ', ')), '; '),
        workplace: places.some((p) => /^remote$/i.test(str(p.city) ?? str(p.name) ?? '')) ? 'remote' : 'unknown',
        postedAt: toIsoDate(j.publishedOn),
        countryCodes: uniqueCodes(places.map((p) => p.countryCode)),
      }),
    ]
  })
}

export async function fetchKeka(slug: string): Promise<ExtractResult> {
  const notFound = () => new ScrapeError('config', `Keka careers site "${slug}" not found`, { status: 404 })
  const host = `https://${encodeURIComponent(slug)}.keka.com`
  const page = await fetchHtml(`${host}/careers`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw notFound()
    throw err
  })
  // A tenant without a careers site redirects elsewhere, and the page it lands on has no organisation id.
  const orgId = page.body.match(ORG_ID)?.[1]
  if (!orgId) throw notFound()
  const { data, raw } = await fetchJson(`${host}/careers/api/embedjobs/default/active/${orgId}`)
  if (!Array.isArray(data)) throw new ScrapeError('schema_invalid', `Keka careers site "${slug}" returned an unexpected response`)
  return { jobs: parseKeka(data, encodeURIComponent(slug)), snapshot: raw, snapshotType: 'json', complete: true }
}
