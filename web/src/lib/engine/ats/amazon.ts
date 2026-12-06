import { ScrapeError } from '../errors'
import { fetchJson } from '../http'
import { cleanText, htmlToText, toIsoDate } from '../text'
import { emptyJob, type ExtractResult, type RawJob } from '../types'
import { asArray, asRecord, joinNonEmpty, str, uniqueCodes } from './shared'

/**
 * Amazon's careers site (amazon.jobs). Its search page reads `search.json`, which returns full postings (description
 * and qualifications included), up to 100 a call. robots.txt only keeps crawlers out of `/internal`.
 *
 * One query can't page past 10,000 results and Amazon has twice that, so the list is read one country at a time, and a
 * country over the cap (the US) is split again by business category (AWS, Devices, Operations, ...). A slice that comes
 * back short of its own count makes the
 * result incomplete, so a partial list never delists anything.
 */
const ORIGIN = 'https://www.amazon.jobs'
const SEARCH = `${ORIGIN}/en/search.json`
const PAGE = 100
const PAGE_DELAY_MS = 200
/** The deepest result a single query can reach. */
const WINDOW = 10_000

interface Slice {
  country?: string
  /** A `business_category` filter value, already in slug form ("aws"). */
  category?: string
}

function searchUrl(slice: Slice, offset: number, withFacets = false): string {
  const p = new URLSearchParams({ result_limit: String(PAGE), sort: 'recent', offset: String(offset) })
  if (slice.country) p.append('normalized_country_code[]', slice.country)
  if (slice.category) p.append('business_category[]', slice.category)
  if (withFacets) {
    p.append('facets[]', 'normalized_country_code')
    p.append('facets[]', 'business_category')
  }
  return `${SEARCH}?${p}`
}

/** A facet is a list of single-entry objects: `[{ "USA": 12478 }, …]`. */
export function readFacet(facets: unknown, name: string): { value: string; count: number }[] {
  return asArray(asRecord(facets)[`${name}_facet`]).flatMap((item) => {
    const [entry] = Object.entries(asRecord(item))
    return entry ? [{ value: entry[0], count: Number(entry[1]) }] : []
  })
}

function sections(j: Record<string, unknown>): string | null {
  const parts = [
    htmlToText(str(j.description)),
    str(j.basic_qualifications) ? `Basic qualifications\n${htmlToText(str(j.basic_qualifications)) ?? ''}` : null,
    str(j.preferred_qualifications) ? `Preferred qualifications\n${htmlToText(str(j.preferred_qualifications)) ?? ''}` : null,
  ].filter((p): p is string => !!p && p.trim().length > 0)
  return parts.length ? parts.join('\n\n').slice(0, 20_000) : null
}

export function parseAmazonPage(data: unknown): { jobs: RawJob[]; hits: number } {
  const body = asRecord(data)
  const jobs = asArray(body.jobs).flatMap((item) => {
    const j = asRecord(item)
    const path = str(j.job_path)
    const title = cleanText(j.title, 300)
    if (!path || !title) return []
    // Each location arrives as a JSON string.
    const places = asArray(j.locations).flatMap((l) => {
      try {
        return [asRecord(typeof l === 'string' ? JSON.parse(l) : l)]
      } catch {
        return []
      }
    })
    return [
      emptyJob({
        externalId: str(j.id_icims) ?? str(j.id),
        url: `${ORIGIN}${path}`,
        title,
        description: sections(j),
        department: str(j.job_category),
        location: joinNonEmpty(places.length ? places.map((p) => p.normalizedLocation ?? p.location) : [j.normalized_location ?? j.location]),
        employmentType: str(j.job_schedule_type),
        // "December  4, 2026" (note the padded day).
        postedAt: toIsoDate(str(j.posted_date)?.replace(/\s+/g, ' ')),
        countryCodes: uniqueCodes(places.map((p) => p.countryIso2a)),
      }),
    ]
  })
  return { jobs, hits: Number(body.hits ?? 0) }
}

export async function fetchAmazon(): Promise<ExtractResult> {
  const jobs: RawJob[] = []
  const raws: string[] = []
  const seen = new Set<string>()
  let complete = true
  let requests = 0

  const get = async (slice: Slice, offset: number, withFacets = false): Promise<unknown> => {
    if (requests++ > 0) await new Promise((r) => setTimeout(r, PAGE_DELAY_MS))
    const { data, raw } = await fetchJson(searchUrl(slice, offset, withFacets))
    if (!Array.isArray(asRecord(data).jobs)) throw new ScrapeError('schema_invalid', 'Amazon response missing jobs')
    if (raws.length < 2) raws.push(raw.slice(0, 200_000))
    return data
  }

  /** Reads every page of one slice, adding postings it hasn't seen. Returns how many the slice gave. */
  const readSlice = async (slice: Slice, expected: number): Promise<void> => {
    let read = 0
    let data = await get(slice, 0)
    for (let offset = 0; ; offset += PAGE) {
      const page = parseAmazonPage(data)
      read += page.jobs.length
      for (const job of page.jobs) {
        const key = String(job.url)
        if (!seen.has(key)) {
          seen.add(key)
          jobs.push(job)
        }
      }
      if (page.jobs.length < PAGE || offset + PAGE >= Math.min(page.hits, WINDOW)) break
      data = await get(slice, offset + PAGE)
    }
    if (read < expected) complete = false
  }

  const overview = await get({}, 0, true)
  const countries = readFacet(asRecord(overview).facets, 'normalized_country_code')
  if (!countries.length) throw new ScrapeError('schema_invalid', 'Amazon search lists no countries')

  for (const { value: country, count } of countries) {
    if (count < WINDOW) {
      await readSlice({ country }, count)
      continue
    }
    // Too many for one query: split this country by business category.
    const categories = readFacet(asRecord(await get({ country }, 0, true)).facets, 'business_category')
    // The categories must add up to the country, or some jobs sit in none of them.
    if (categories.reduce((sum, c) => sum + c.count, 0) < count) complete = false
    for (const { value: category, count: n } of categories) {
      // Still over the cap after the split: the tail is out of reach.
      if (n > WINDOW) complete = false
      await readSlice({ country, category }, Math.min(n, WINDOW))
    }
  }

  return { jobs, snapshot: raws.join('\n').slice(0, 2_000_000), snapshotType: 'json', complete }
}
