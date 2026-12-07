import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { httpFetch } from '../http'
import { cleanText, htmlToText, toIsoDate, toInt } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { joinNonEmpty, notModifiedResult } from './shared'

/** Personio serves every tenant's public feed as XML, on .de for most and .com for the rest. */
const HOSTS = ['jobs.personio.de', 'jobs.personio.com']

const SCHEDULE: Record<string, string> = { 'full-time': 'full_time', 'part-time': 'part_time', 'full-or-part-time': 'full_time' }

export function parsePersonio(xml: string, slug: string, host = HOSTS[0]): RawJob[] {
  const $ = cheerio.load(xml, { xmlMode: true })
  return $('position')
    .toArray()
    .map((el) => {
      const p = $(el)
      const text = (selector: string) => p.children(selector).first().text().trim() || null
      const id = text('id')
      const offices = [text('office'), ...p.find('additionalOffices > office').toArray().map((o) => $(o).text().trim())]
      const description = p
        .find('jobDescriptions > jobDescription')
        .toArray()
        .map((d) => {
          const heading = cleanText($(d).children('name').text(), 200)
          const body = htmlToText($(d).children('value').text())
          return [heading, body].filter(Boolean).join('\n')
        })
        .filter(Boolean)
        .join('\n\n')
      const salary = p.children('salaryInformation').first()
      const yearly = salary.children('type').text().trim() === 'yearly'
      const schedule = (text('schedule') ?? '').toLowerCase()
      const contract = (text('employmentType') ?? '').toLowerCase()
      return emptyJob({
        externalId: id,
        url: id ? `https://${slug}.${host}/job/${id}` : null,
        title: cleanText(text('name'), 300),
        description: description || null,
        department: text('department'),
        location: joinNonEmpty(offices, '; '),
        employmentType: SCHEDULE[schedule] === 'part_time' ? 'part_time' : contract === 'intern' ? 'internship' : (SCHEDULE[schedule] ?? null),
        postedAt: toIsoDate(text('createdAt')),
        salaryMin: yearly ? toInt(salary.children('min').text()) : null,
        salaryMax: yearly ? toInt(salary.children('max').text()) : null,
        salaryCurrency: yearly ? (salary.children('currencyCode').text().trim() || null) : null,
      })
    })
}

export async function fetchPersonio(slug: string, etag?: string): Promise<ExtractResult> {
  const id = encodeURIComponent(slug)
  let lastError: unknown
  for (const host of HOSTS) {
    try {
      const res = await httpFetch(`https://${id}.${host}/xml`, { headers: { Accept: 'application/xml,text/xml,*/*' }, ifNoneMatch: etag })
      if (res.status === 304 && etag) return notModifiedResult(res.etag ?? etag)
      if (!/<workzag-jobs[\s>]/.test(res.body)) throw new ScrapeError('schema_invalid', 'Personio response is not a job feed')
      return { jobs: parsePersonio(res.body, id, host), snapshot: res.body, snapshotType: 'json', complete: true, etag: res.etag }
    } catch (err) {
      lastError = err
      // A tenant lives on one host: try the other only when this one doesn't know it. Outages and blocks are real failures.
      const missing = err instanceof ScrapeError && ['http_4xx', 'config', 'schema_invalid'].includes(err.errorClass)
      if (!missing) throw err
    }
  }
  throw new ScrapeError('config', `Personio company "${slug}" not found`, { status: 404, cause: lastError })
}
