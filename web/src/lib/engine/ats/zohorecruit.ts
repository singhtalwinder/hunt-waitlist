import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { joinNonEmpty, str, uniqueCodes } from './shared'

/** Regional Zoho domains a careers site can live on. */
export const ZOHO_DOMAINS = ['com', 'eu', 'in', 'com.au', 'com.cn', 'jp', 'sa', 'ca'] as const

/**
 * Zoho Recruit (`{company}.zohorecruit.com/jobs/Careers`): the careers page embeds every published opening, with
 * its description, as JSON in a hidden `<input id="jobs">`.
 */
export function parseZohoRecruit(html: string, slug: string, tld = 'com'): RawJob[] {
  const value = cheerio.load(html)('#jobs').attr('value')
  if (!value) return []
  let rows: unknown
  try {
    rows = JSON.parse(value)
  } catch {
    return []
  }
  if (!Array.isArray(rows)) return []
  return rows.flatMap((row): RawJob[] => {
    const j = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>
    const id = str(j.id)
    if (!id || j.Publish === false) return []
    return [
      emptyJob({
        externalId: id,
        url: `https://${slug}.zohorecruit.${tld}/jobs/Careers/${id}`,
        title: cleanText(j.Posting_Title ?? j.Job_Opening_Name, 300),
        description: htmlToText(str(j.Job_Description)),
        department: str(j.Industry),
        location: joinNonEmpty([j.City, j.State, j.Country], ', '),
        workplace: j.Remote_Job === true ? 'remote' : 'unknown',
        employmentType: str(j.Job_Type),
        postedAt: toIsoDate(j.Date_Opened),
        countryCodes: uniqueCodes([j.Country]),
      }),
    ]
  })
}

export async function fetchZohoRecruit(slug: string, tld = 'com'): Promise<ExtractResult> {
  const domain = (ZOHO_DOMAINS as readonly string[]).includes(tld) ? tld : 'com'
  const res = await fetchHtml(`https://${encodeURIComponent(slug)}.zohorecruit.${domain}/jobs/Careers`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `Zoho Recruit site "${slug}" not found`, { status: 404 })
    throw err
  })
  if (!/id="jobs"/.test(res.body)) throw new ScrapeError('config', `Zoho Recruit site "${slug}" has no careers page`, { status: 404 })
  return { jobs: parseZohoRecruit(res.body, encodeURIComponent(slug), domain), snapshot: res.body.slice(0, 2_000_000), snapshotType: 'html', complete: true }
}
