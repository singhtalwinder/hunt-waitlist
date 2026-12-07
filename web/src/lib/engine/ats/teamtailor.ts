import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { httpFetch } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { joinNonEmpty, notModifiedResult, uniqueCodes } from './shared'

/** Teamtailor publishes every tenant's open jobs as an RSS feed with a location extension. */
export function parseTeamtailor(xml: string): RawJob[] {
  const $ = cheerio.load(xml, { xmlMode: true })
  return $('item')
    .toArray()
    .map((el) => {
      const item = $(el)
      const text = (selector: string) => item.children(selector).first().text().trim() || null
      const locations = item
        .find('tt\\:location, location')
        .toArray()
        .map((l) => {
          const loc = $(l)
          const field = (name: string) => loc.children(`tt\\:${name}, ${name}`).first().text().trim() || null
          return { city: field('city'), country: field('country'), name: field('name') }
        })
      const remote = (text('remoteStatus') ?? 'none').toLowerCase()
      return emptyJob({
        externalId: text('guid'),
        url: text('link'),
        title: cleanText(text('title'), 300),
        description: htmlToText(item.children('description').first().text()),
        department: item.children('tt\\:department, department').first().text().trim() || null,
        location: joinNonEmpty(locations.map((l) => joinNonEmpty([l.name, l.city, l.country], ', ')), '; '),
        workplace: remote === 'fully' || remote === 'remote' ? 'remote' : remote === 'hybrid' ? 'hybrid' : 'unknown',
        postedAt: toIsoDate(text('pubDate')),
        countryCodes: uniqueCodes(locations.map((l) => l.country)),
      })
    })
}

export async function fetchTeamtailor(slug: string, etag?: string): Promise<ExtractResult> {
  try {
    const res = await httpFetch(`https://${encodeURIComponent(slug)}.teamtailor.com/jobs.rss`, {
      headers: { Accept: 'application/rss+xml,application/xml,*/*' },
      ifNoneMatch: etag,
    })
    if (res.status === 304 && etag) return notModifiedResult(res.etag ?? etag)
    if (!/<rss[\s>]/.test(res.body)) throw new ScrapeError('schema_invalid', 'Teamtailor response is not an RSS feed')
    return { jobs: parseTeamtailor(res.body), snapshot: res.body, snapshotType: 'json', complete: true, etag: res.etag }
  } catch (err) {
    if (err instanceof ScrapeError && err.status === 404) {
      throw new ScrapeError('config', `Teamtailor company "${slug}" not found`, { status: 404 })
    }
    throw err
  }
}
