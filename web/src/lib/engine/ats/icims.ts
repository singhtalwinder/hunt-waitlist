import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { countryCode, uniqueCodes } from './shared'

const PAGE_DELAY_MS = 300

/** iCIMS lists locations as "US-TX-Austin | GB-LND-London": country, region, city. */
function readLocation(raw: string): { text: string | null; codes: string[] } {
  const places = raw
    .split('|')
    .map((p) => p.trim())
    .filter(Boolean)
  const codes: string[] = []
  const text = places.map((place) => {
    const [cc, ...rest] = place.split('-')
    const code = rest.length && /^[A-Za-z]{2}$/.test(cc) ? countryCode(cc) : null
    if (!code) return place
    codes.push(code)
    const [region, ...city] = rest.length > 1 ? rest : ['', ...rest]
    return [city.join('-'), region, code].filter(Boolean).join(', ')
  })
  return { text: text.length ? [...new Set(text)].join('; ') : null, codes: uniqueCodes(codes) }
}

/** One page of an iCIMS job search. Descriptions are not in the list (only a teaser), so they are fetched per job. */
export function parseIcimsPage(html: string): { jobs: RawJob[]; pages: number } {
  const $ = cheerio.load(html)
  const pages = Number($('.iCIMS_SubHeader_Jobs').first().text().match(/Page\s+\d+\s+of\s+(\d+)/i)?.[1] ?? 1)
  const jobs = $('li.iCIMS_JobCardItem')
    .toArray()
    .map((el) => {
      const card = $(el)
      const link = card.find('.title a').first()
      const href = link.attr('href') ?? ''
      const url = href.replace(/[?#].*$/, '')
      const id = url.match(/\/jobs\/(\d+)\//)?.[1] ?? null
      const location = readLocation(card.find('.header.left span:not(.sr-only)').first().text())
      return emptyJob({
        externalId: id,
        url: url || null,
        title: cleanText(link.find('h3').first().text() || link.attr('title')?.replace(/^\d+\s*-\s*/, ''), 300),
        location: location.text,
        countryCodes: location.codes,
      })
    })
  return { jobs, pages: Number.isFinite(pages) && pages > 0 ? pages : 1 }
}

export async function fetchIcims(slug: string): Promise<ExtractResult> {
  const base = `https://${encodeURIComponent(slug)}.icims.com/jobs/search`
  const jobs: RawJob[] = []
  const bodies: string[] = []
  let pages = 1
  let page = 0
  try {
    while (page < pages) {
      if (page > 0) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS))
      const res = await fetchHtml(`${base}?ss=1&in_iframe=1&pr=${page}`)
      if (!/iCIMS_JobsTable|iCIMS_SubHeader/.test(res.body) && page === 0) {
        throw new ScrapeError('schema_invalid', 'iCIMS response is not a job search page')
      }
      const parsed = parseIcimsPage(res.body)
      if (page === 0) pages = parsed.pages
      bodies.push(res.body)
      jobs.push(...parsed.jobs)
      if (!parsed.jobs.length) break
      page += 1
    }
  } catch (err) {
    if (err instanceof ScrapeError && (err.status === 404 || err.errorClass === 'schema_invalid') && page === 0) {
      throw new ScrapeError('config', `iCIMS portal "${slug}" not found`, { status: 404 })
    }
    throw err
  }
  return { jobs, snapshot: bodies.join('\n').slice(0, 2_000_000), snapshotType: 'html', complete: true }
}
