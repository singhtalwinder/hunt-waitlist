import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'

/**
 * Jobvite (`jobs.jobvite.com/{company}/jobs`): tables of `jv-job-list-name` / `jv-job-list-location` rows under a
 * department heading. Each job page carries a JobPosting block, so descriptions are read from there.
 * Locations lead with the work style ("Hybrid Remote, Boston, Massachusetts").
 */
export function parseJobvite(html: string, slug: string): RawJob[] {
  const $ = cheerio.load(html)
  const jobs: RawJob[] = []
  $('table.jv-job-list').each((_, table) => {
    const department = cleanText($(table).prevAll('h3').first().text(), 200)
    $(table)
      .find('tr')
      .each((__, row) => {
        const link = $(row).find('.jv-job-list-name a').first()
        const href = link.attr('href')
        if (!href) return
        const url = new URL(href, `https://jobs.jobvite.com/${slug}/`).toString()
        const raw = cleanText($(row).find('.jv-job-list-location').first().text().replace(/\s*,\s*/g, ', '), 300)
        const style = raw?.match(/^(hybrid remote|hybrid|remote|on-?site)\b[,\s]*/i)?.[1]?.toLowerCase() ?? null
        const location = raw ? raw.replace(/^(hybrid remote|hybrid|remote|on-?site)\b[,\s]*/i, '').trim() || raw : null
        jobs.push(
          emptyJob({
            externalId: url.match(/\/job\/([A-Za-z0-9]+)/)?.[1] ?? null,
            url,
            title: cleanText(link.text(), 300),
            department,
            location,
            workplace: style?.includes('hybrid') ? 'hybrid' : style === 'remote' ? 'remote' : style?.startsWith('on') ? 'onsite' : 'unknown',
          }),
        )
      })
  })
  return jobs
}

export async function fetchJobvite(slug: string): Promise<ExtractResult> {
  const res = await fetchHtml(`https://jobs.jobvite.com/${encodeURIComponent(slug)}/jobs`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `Jobvite company "${slug}" not found`, { status: 404 })
    throw err
  })
  const jobs = parseJobvite(res.body, encodeURIComponent(slug))
  // A real board with no openings still has the careers-site markup; a wrong slug does not.
  if (!jobs.length && !/jv-/.test(res.body)) throw new ScrapeError('config', `Jobvite company "${slug}" not found`, { status: 404 })
  return { jobs, snapshot: res.body.slice(0, 2_000_000), snapshotType: 'html', complete: true }
}
