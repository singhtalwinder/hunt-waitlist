import * as cheerio from 'cheerio'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import { cleanText } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, str, uniqueCodes, workplaceFrom } from './shared'

/**
 * Y Combinator's job pages (`ycombinator.com/companies/{slug}/jobs`, the same openings Work at a Startup shows). A
 * startup that hires through YC often has no careers page of its own, only a link to this one.
 *
 * The page is rendered on the server and embeds its data as JSON in the `data-page` attribute (Inertia), so the whole
 * list is one plain request: no JavaScript, no pagination. The list carries no description, but each job's page has a
 * `JobPosting` JSON-LD block, which the generic detail reader already understands.
 */
export const YC_ORIGIN = 'https://www.ycombinator.com'

/** The page's embedded Inertia payload (`{ component, props, … }`), or null when the page has none. */
export function readInertiaPage(html: string): Record<string, unknown> | null {
  const raw = cheerio.load(html)('[data-page]').first().attr('data-page')
  if (!raw) return null
  try {
    return asRecord(JSON.parse(raw))
  } catch {
    return null
  }
}

const SYMBOL_CURRENCY: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR' }

/** `"$110K - $180K"` or `"€90K"` as whole amounts a year, or nulls when the text isn't a pay range. */
export function parseYcSalary(text: unknown): { min: number | null; max: number | null; currency: string | null } {
  const none = { min: null, max: null, currency: null }
  const s = str(text)
  if (!s) return none
  // "120,000" (thousands separators) or "1.5" (a decimal, usually before a K or M).
  const amounts = [...s.matchAll(/([$€£¥₹])\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([km])?/gi)]
  if (!amounts.length) return none
  const values = amounts.map((m) => {
    const n = Number(m[2].replace(/,/g, ''))
    const unit = m[3]?.toLowerCase()
    return Math.round(unit === 'k' ? n * 1_000 : unit === 'm' ? n * 1_000_000 : n)
  })
  const currency = SYMBOL_CURRENCY[amounts[0][1]] ?? null
  const min = Math.min(...values)
  const max = Math.max(...values)
  // A bare "$20" is an hourly rate in disguise; only believe amounts that read as yearly pay.
  if (!currency || max < 1_000) return none
  return { min, max, currency }
}

/** ISO country codes at the end of each place in a location ("New York, NY, US; London, GB"). */
function countriesOf(location: string | null): string[] {
  if (!location) return []
  return uniqueCodes(location.split(/\s*(?:;|\/|\bor\b)\s*/i).map((place) => place.split(',').pop()?.trim()))
}

export function parseYcJobs(page: unknown): RawJob[] {
  return asArray(asRecord(asRecord(asRecord(page).props)).jobPostings).flatMap((item) => {
    const j = asRecord(item)
    const path = str(j.url)
    const title = cleanText(j.title, 300)
    if (!path || !title) return []
    const location = cleanText(j.location, 300)
    const pay = parseYcSalary(j.salaryRange)
    return [
      emptyJob({
        externalId: str(j.id),
        url: path.startsWith('http') ? path : `${YC_ORIGIN}${path}`,
        title,
        department: str(j.prettyRole),
        location,
        workplace: workplaceFrom(location),
        employmentType: str(j.type),
        salaryMin: pay.min,
        salaryMax: pay.max,
        salaryCurrency: pay.currency,
        countryCodes: countriesOf(location),
      }),
    ]
  })
}

/** What YC holds for a company: its openings, and the website the founders gave YC. */
export interface YcBoard {
  jobs: RawJob[]
  website: string | null
  name: string | null
  body: string
}

export async function readYcBoard(slug: string): Promise<YcBoard> {
  const res = await fetchHtml(`${YC_ORIGIN}/companies/${encodeURIComponent(slug)}/jobs`).catch((err) => {
    if (err instanceof ScrapeError && err.status === 404) throw new ScrapeError('config', `YC company "${slug}" not found`, { status: 404 })
    throw err
  })
  const page = readInertiaPage(res.body)
  const props = asRecord(asRecord(page).props)
  if (!page || !Array.isArray(props.jobPostings)) throw new ScrapeError('config', `YC company "${slug}" has no jobs page`, { status: 404 })
  const company = asRecord(props.company)
  return { jobs: parseYcJobs(page), website: str(company.website), name: str(company.name), body: res.body }
}

export async function fetchYc(slug: string): Promise<ExtractResult> {
  const board = await readYcBoard(slug)
  return { jobs: board.jobs, snapshot: board.body.slice(0, 2_000_000), snapshotType: 'html', complete: true }
}
