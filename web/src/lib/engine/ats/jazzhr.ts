import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'

/**
 * JazzHR (`{company}.applytojob.com`): the board is one HTML page of `li.list-group-item` rows, with a department
 * heading on the first row of each group. Each job page carries a JobPosting block, so descriptions are read from there.
 */
export function parseJazzhr(html: string): RawJob[] {
  const $ = cheerio.load(html)
  let department: string | null = null
  const jobs: RawJob[] = []
  $('li.list-group-item').each((_, el) => {
    const row = $(el)
    const heading = cleanText(row.find('.department-heading').first().text(), 200)
    if (heading) department = heading
    const link = row.find('.list-group-item-heading a').first()
    const url = link.attr('href')
    if (!url) return
    const place = cleanText(row.find('.fa-map-marker').first().parent().text(), 300)
    jobs.push(
      emptyJob({
        externalId: url.match(/\/apply\/([A-Za-z0-9]+)/)?.[1] ?? null,
        url,
        title: cleanText(link.text(), 300),
        department,
        location: place,
        workplace: place && /^remote\b/i.test(place) ? 'remote' : 'unknown',
      }),
    )
  })
  return jobs
}

export async function fetchJazzhr(slug: string): Promise<ExtractResult> {
  const res = await fetchHtml(`https://${encodeURIComponent(slug)}.applytojob.com/apply`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `JazzHR board "${slug}" not found`, { status: 404 })
    throw err
  })
  // An unknown tenant lands on JazzHR's own site instead of a board.
  if (!/list-group-item|applytojob/i.test(res.body) || !res.url.includes('applytojob.com')) {
    throw new ScrapeError('config', `JazzHR board "${slug}" not found`, { status: 404 })
  }
  return { jobs: parseJazzhr(res.body), snapshot: res.body.slice(0, 2_000_000), snapshotType: 'html', complete: true }
}
