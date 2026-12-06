import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { politeFetch } from './polite'
import { str } from './shared'

/**
 * SAP SuccessFactors Career Site Builder ("RMK") sites, on the employer's own domain (`careers.acme.com`). Many Hong
 * Kong, Asian and large corporate employers run one. There is no public API, but the list pages are plain HTML:
 *
 *   `/go/{Category}/{id}/` and `/go/{Category}/{id}/{startrow}/`     one page per 25 rows
 *   `/search/?q=&startrow={n}`                                       the same table behind the search box
 *
 * Each row is a `tr.data-row` whose cells carry `headers="hdr…"`, and the header cell's text says what the column is.
 * Which columns exist is the employer's choice (Hang Lung's "Headquarters / Project" column is where the city is), so
 * columns are read by their header, and when none says "location" the other cells are used as the location text.
 *
 * The pages are read like a visitor would: robots.txt first, one request at a time per host (`politeFetch`).
 * Job pages are `/job/{Title}/{numeric id}/`.
 */
export interface SuccessFactorsConfig {
  /** `https://careers.acme.com` */
  origin: string
  /** `/go/All-Jobs/9154401/` or `/search/` */
  listPath: string
}

/** Rows per page we are ready to read, so one scrape never walks an endless list. */
const MAX_PAGES = 60
const LOCATION_HEADER = /location|city|country|region|office|place|site|address|地點|地点|工作地|勤務地/i
const DEPARTMENT_HEADER = /department|team|function|division|business|category|職|部門|部门/i
const DATE_HEADER = /date|posted/i
const JOB_PATH = /\/job\/[^/]+\/(\d{5,})\/?$/

/** The site and list page of a Career Site Builder URL, or null for any other URL. */
export function parseSuccessFactorsUrl(input: string): SuccessFactorsConfig | null {
  try {
    const u = new URL(input)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    // The vendor's own hosts (the classic `career10.successfactors.com` portal, asset CDNs) are not customer sites.
    if (/(^|\.)(successfactors\.(com|eu)|jobs2web\.com|sap\.com)$/i.test(u.hostname) && !/^(jobs|careers?)\./i.test(u.hostname)) return null
    const origin = `https://${u.hostname.toLowerCase()}`
    const go = u.pathname.match(/^\/go\/([^/]+)\/(\d+)(?:\/\d+)?\/?$/)
    if (go) return { origin, listPath: `/go/${go[1]}/${go[2]}/` }
    if (/^\/search\/?$/.test(u.pathname)) return { origin, listPath: '/search/' }
    return null
  } catch {
    return null
  }
}

export function successFactorsConfigFrom(config: Record<string, unknown>, url?: string | null): SuccessFactorsConfig {
  const origin = str(config.origin)
  const listPath = str(config.listPath)
  if (origin && listPath) return { origin, listPath }
  const parsed = url ? parseSuccessFactorsUrl(url) : null
  if (parsed) return parsed
  throw new ScrapeError('config', 'SuccessFactors recipe needs an origin and a list path')
}

/** A listing page's address: the first page as given, later pages by start row. */
export function successFactorsPageUrl(cfg: SuccessFactorsConfig, startRow: number): string {
  if (cfg.listPath.startsWith('/go/')) return `${cfg.origin}${cfg.listPath}${startRow > 0 ? `${startRow}/` : ''}?q=&sortColumn=referencedate&sortDirection=desc`
  return `${cfg.origin}${cfg.listPath}?q=&sortColumn=referencedate&sortDirection=desc${startRow > 0 ? `&startrow=${startRow}` : ''}`
}

export interface SuccessFactorsPage {
  jobs: RawJob[]
  /** "Results 1 – 25 of 47": the 47, or null when the page does not say. */
  total: number | null
}

export function parseSuccessFactorsPage(html: string, origin: string): SuccessFactorsPage {
  const $ = cheerio.load(html)
  // What each column is, by the text of its header cell.
  const headers = new Map<string, string>()
  $('th[id]').each((_, th) => {
    headers.set($(th).attr('id') ?? '', cleanText($(th).text(), 80) ?? '')
  })

  const jobs: RawJob[] = []
  $('tr.data-row').each((_, row) => {
    const link = $(row).find('a.jobTitle-link').first()
    const href = link.attr('href')
    const title = cleanText(link.text(), 300)
    if (!href || !title) return
    let url: string
    try {
      url = new URL(href, origin).toString()
    } catch {
      return
    }
    const locations: string[] = []
    const others: string[] = []
    let department: string | null = null
    let postedAt: string | null = null
    $(row)
      .children('td')
      .each((__, td) => {
        const cell = $(td)
        if (cell.hasClass('colTitle') || cell.find('a.jobTitle-link').length) return
        // The mobile layout repeats each value inside the title cell; the desktop cells are the ones with `headers`.
        const label = headers.get((cell.attr('headers') ?? '').trim()) ?? ''
        const text = cleanText(cell.text(), 300)
        if (!text) return
        // A date with no zone ("Dec 1, 2026") is a calendar day, not the machine's local midnight.
        if (DATE_HEADER.test(label)) postedAt ??= toIsoDate(/\b(utc|gmt)\b|z$|[+-]\d{2}:?\d{2}$/i.test(text) ? text : `${text} UTC`)
        else if (LOCATION_HEADER.test(label)) locations.push(text)
        else if (DEPARTMENT_HEADER.test(label)) {
          department ??= text
          others.push(text)
        } else others.push(text)
      })
    jobs.push(
      emptyJob({
        externalId: url.match(JOB_PATH)?.[1] ?? null,
        url,
        title,
        // No column says "location": the other cells are the best place text there is, and the location parser only
        // reads the places named in them.
        location: locations.length ? [...new Set(locations)].join('; ') : others.length ? [...new Set(others)].join('; ') : null,
        department,
        postedAt,
      }),
    )
  })

  const label = $('.paginationLabel').first().text()
  const total = Number(label.match(/of\s*([\d,]+)/i)?.[1]?.replace(/,/g, ''))
  return { jobs, total: Number.isFinite(total) && total > 0 ? total : null }
}

export async function fetchSuccessFactors(cfg: SuccessFactorsConfig): Promise<ExtractResult> {
  const first = await politeFetch(successFactorsPageUrl(cfg, 0), { retries: 1 }).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `SuccessFactors site ${cfg.origin}${cfg.listPath} not found`, { status: 404 })
    throw err
  })
  const page = parseSuccessFactorsPage(first.body, cfg.origin)
  if (!page.jobs.length && !/data-row|paginationLabel|jobTitle-link/.test(first.body)) {
    throw new ScrapeError('schema_invalid', `${cfg.origin}${cfg.listPath} is not a SuccessFactors job list`)
  }
  const jobs = [...page.jobs]
  const seen = new Set(page.jobs.map((j) => String(j.url)))
  const pageSize = page.jobs.length
  let complete = true
  if (pageSize && page.total && page.total > pageSize) {
    let pages = 1
    for (let start = pageSize; start < page.total; start += pageSize) {
      if (pages >= MAX_PAGES) {
        complete = false
        break
      }
      let more: SuccessFactorsPage
      try {
        more = parseSuccessFactorsPage((await politeFetch(successFactorsPageUrl(cfg, start), { retries: 1 })).body, cfg.origin)
      } catch {
        // A page that fails to load makes the list partial, so nothing is delisted on its account.
        complete = false
        break
      }
      pages += 1
      const fresh = more.jobs.filter((j) => !seen.has(String(j.url)))
      if (!fresh.length) break
      for (const j of fresh) seen.add(String(j.url))
      jobs.push(...fresh)
    }
    // Fewer jobs than the page says exist means the list is partial, whatever stopped the walk.
    if (jobs.length < page.total) complete = false
  }
  return { jobs, snapshot: first.body, snapshotType: 'html', complete, finalUrl: first.url }
}

/** The plain-text description of one job page (`span[itemprop=description]`), or null for a page that has none. */
export async function describeSuccessFactors(jobUrl: string): Promise<{ description: string | null }> {
  if (!JOB_PATH.test(new URL(jobUrl).pathname)) throw new ScrapeError('config', `Not a SuccessFactors job URL: ${jobUrl}`)
  const res = await politeFetch(jobUrl, { retries: 1 })
  const $ = cheerio.load(res.body)
  const html = $('[itemprop="description"]').first().html()
  return { description: htmlToText(html) }
}
