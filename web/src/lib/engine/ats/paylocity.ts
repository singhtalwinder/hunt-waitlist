import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/** The JSON object assigned to `window.pageData`, found by matching braces so strings containing `}` don't end it early. */
export function readPageData(html: string): Record<string, unknown> | null {
  const start = html.indexOf('window.pageData')
  if (start < 0) return null
  const open = html.indexOf('{', start)
  if (open < 0) return null
  let depth = 0
  let inString = false
  for (let i = open; i < html.length; i += 1) {
    const ch = html[i]
    if (inString) {
      if (ch === '\\') i += 1
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '{') depth += 1
    else if (ch === '}' && --depth === 0) {
      try {
        return asRecord(JSON.parse(html.slice(open, i + 1)))
      } catch {
        return null
      }
    }
  }
  return null
}

/**
 * Paylocity (`recruiting.paylocity.com/recruiting/jobs/All/{company guid}`): the board page embeds the openings as
 * `window.pageData`. The list carries no description; each job's page has it in `.job-preview-details`.
 */
export function parsePaylocity(page: unknown): RawJob[] {
  return asArray(asRecord(page).Jobs).map((item) => {
    const j = asRecord(item)
    const place = asRecord(j.JobLocation)
    const id = str(j.JobId)
    return emptyJob({
      externalId: id,
      url: id ? `https://recruiting.paylocity.com/Recruiting/Jobs/Details/${id}` : null,
      title: cleanText(j.JobTitle, 300),
      department: str(j.HiringDepartment),
      location: str(j.LocationName) ?? joinNonEmpty([place.City, place.State, place.Country], ', '),
      workplace: j.IsRemote === true ? 'remote' : 'unknown',
      postedAt: toIsoDate(j.PublishedDate),
      countryCodes: uniqueCodes([place.Country]),
    })
  })
}

export async function fetchPaylocity(slug: string): Promise<ExtractResult> {
  const res = await fetchHtml(`https://recruiting.paylocity.com/recruiting/jobs/All/${encodeURIComponent(slug)}`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `Paylocity board "${slug}" not found`, { status: 404 })
    throw err
  })
  const page = readPageData(res.body)
  if (!page || !Array.isArray(page.Jobs)) throw new ScrapeError('config', `Paylocity board "${slug}" not found`, { status: 404 })
  return { jobs: parsePaylocity(page), snapshot: res.body.slice(0, 2_000_000), snapshotType: 'html', complete: true }
}

export async function describePaylocity(url: string) {
  const res = await fetchHtml(url, { retries: 1 })
  const $ = cheerio.load(res.body)
  return { description: htmlToText($('.job-preview-details').first().html()) }
}
