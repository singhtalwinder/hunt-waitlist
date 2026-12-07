import * as cheerio from 'cheerio'
import { htmlToText, normalizeUrl, sha256 } from '../text'
import { describeSmartRecruiters, fetchSmartRecruiters } from '../ats/smartrecruiters'
import { fetchAshby } from '../ats/ashby'
import { describeBamboo, fetchBamboo } from '../ats/bamboohr'
import { fetchBreezy } from '../ats/breezy'
import { fetchGem } from '../ats/gem'
import { fetchHibob } from '../ats/hibob'
import { fetchJazzhr } from '../ats/jazzhr'
import { fetchJobvite } from '../ats/jobvite'
import { fetchKeka } from '../ats/keka'
import { describeSuccessFactors, fetchSuccessFactors, successFactorsConfigFrom } from '../ats/successfactors'
import { describePaylocity, fetchPaylocity } from '../ats/paylocity'
import { describeRippling, fetchRippling } from '../ats/rippling'
import { fetchZohoRecruit } from '../ats/zohorecruit'
import { fetchGreenhouse } from '../ats/greenhouse'
import { describeGreen, fetchGreen } from '../ats/green'
import { fetchIcims } from '../ats/icims'
import { fetchLever } from '../ats/lever'
import { describeOracle, fetchOracle, oracleConfigFrom } from '../ats/oracle'
import { fetchPersonio } from '../ats/personio'
import { fetchPinpoint } from '../ats/pinpoint'
import { fetchRecruitee } from '../ats/recruitee'
import { fetchTeamtailor } from '../ats/teamtailor'
import { fetchWorkable } from '../ats/workable'
import { describeWantedly, fetchWantedly } from '../ats/wantedly'
import { fetchYc } from '../ats/yc'
import { fetchAmazon } from '../ats/amazon'
import { describeApple, fetchApple } from '../ats/apple'
import { describeEightfold, eightfoldConfigFrom, fetchEightfold } from '../ats/eightfold'
import { fetchGoogle, googleConfigFrom } from '../ats/google'
import { describeWorkday, fetchWorkday, workdayConfigFrom } from '../ats/workday'
import { renderPage } from '../browser'
import { ScrapeError } from '../errors'
import { fetchHtml, mapLimit } from '../http'
import type { ExtractResult, Recipe, SourceMethod } from '../types'
import { extractHtmlJobs } from './html'
import { extractJsonLdJobs } from './jsonld'
import { learnLinkRule } from './learn'
import { extractJobsWithLlm, pageDigest } from './llm'
import { fetchSitemapJobs, sitemapConfigFrom } from './sitemap'

function requireSlug(recipe: Recipe): string {
  if (!recipe.atsSlug) throw new ScrapeError('config', `${recipe.method} recipe is missing an ATS slug`)
  return recipe.atsSlug
}

function requireUrl(recipe: Recipe): string {
  if (!recipe.url) throw new ScrapeError('config', `${recipe.method} recipe is missing a URL`)
  return recipe.url
}

function fromPage(html: string, url: string, jobs: ExtractResult['jobs'], complete = true): ExtractResult {
  return { jobs, snapshot: html, snapshotType: 'html', complete, finalUrl: url }
}

/**
 * Extra job-list pages found at detection time (one per team, office, or "view all" page).
 * A page that fails to load makes the result incomplete, so a flaky page never delists jobs.
 */
async function fetchExtraListings(value: unknown, primaryUrl: string): Promise<{ jobs: ExtractResult['jobs']; complete: boolean }> {
  const urls = (Array.isArray(value) ? value : [])
    .filter((u): u is string => typeof u === 'string' && u !== primaryUrl)
    .slice(0, 5)
  if (!urls.length) return { jobs: [], complete: true }
  const settled = await mapLimit(urls, 3, async (url) => {
    const page = await fetchHtml(url, { retries: 1 })
    const jsonLd = extractJsonLdJobs(page.body, page.url)
    return jsonLd.length ? jsonLd : extractHtmlJobs(page.body, page.url)
  })
  return {
    jobs: settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : [])),
    complete: settled.every((s) => s.status === 'fulfilled'),
  }
}

function htmlOptionsFrom(config: Record<string, unknown>): { jobPathPrefix?: string; jobSlugPattern?: string } {
  if (typeof config.jobPathPrefix !== 'string' || !config.jobPathPrefix.startsWith('/')) return {}
  return { jobPathPrefix: config.jobPathPrefix, ...(typeof config.jobSlugPattern === 'string' ? { jobSlugPattern: config.jobSlugPattern } : {}) }
}


const MAX_LIST_PAGES = 30

export interface Pagination {
  param: string
  /** `offset`: the parameter counts jobs (startrow=25, 50, …). `page`: it counts pages starting at `start`. */
  style: 'offset' | 'page'
  step: number
  start: number
}

export function paginationFrom(config: Record<string, unknown>): Pagination | null {
  const param = config.pageParam
  if (typeof param !== 'string' || !param) return null
  const style = config.pageStyle === 'page' ? 'page' : 'offset'
  const step = Number(config.pageStep)
  const start = Number(config.pageStart)
  if (style === 'offset' && !(step > 0)) return null
  return { param, style, step: step > 0 ? step : 1, start: Number.isFinite(start) ? start : 1 }
}

export function pageUrl(base: string, pagination: Pagination, index: number): string {
  const u = new URL(base)
  u.searchParams.set(pagination.param, String(pagination.style === 'offset' ? index * pagination.step : pagination.start + index))
  return u.toString()
}

/**
 * Reads page 2, 3, … of a paginated job list until a page adds nothing new. A page that fails to load, or hitting
 * the page cap, makes the result incomplete, so a partial list never delists jobs.
 */
async function readMorePages(
  firstUrl: string,
  firstJobs: ExtractResult['jobs'],
  pagination: Pagination,
  load: (url: string) => Promise<{ html: string; url: string }>,
  extract: (html: string, url: string) => ExtractResult['jobs'],
): Promise<{ jobs: ExtractResult['jobs']; complete: boolean }> {
  const jobs = [...firstJobs]
  const seen = new Set(firstJobs.map((j) => normalizeUrl(String(j.url ?? ''))))
  for (let i = 1; i <= MAX_LIST_PAGES; i++) {
    let page: { html: string; url: string }
    try {
      page = await load(pageUrl(firstUrl, pagination, i))
    } catch {
      return { jobs, complete: false }
    }
    const fresh = extract(page.html, page.url).filter((j) => !seen.has(normalizeUrl(String(j.url ?? ''))))
    if (!fresh.length) return { jobs, complete: true }
    for (const j of fresh) seen.add(normalizeUrl(String(j.url ?? '')))
    jobs.push(...fresh)
  }
  return { jobs, complete: false }
}

function dedupeByUrl(jobs: ExtractResult['jobs']): ExtractResult['jobs'] {
  const seen = new Set<string>()
  return jobs.filter((j) => {
    const key = normalizeUrl(String(j.url ?? ''))
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Pages a sampling caller reads from a board that would otherwise take hundreds of requests (20 jobs each). */
const SAMPLE_REQUESTS = 5

/**
 * Runs the recipe's extractor. Throws ScrapeError on failure; never returns invalid shapes. `etag` is the one the last
 * full read returned; boards that honour it answer "not modified" with `pageUnchanged` set and no jobs (see
 * `ETAG_METHODS` in `list-state.ts`). Every other method ignores it.
 */
export async function runExtractor(recipe: Recipe, options: { sample?: boolean; etag?: string } = {}): Promise<ExtractResult> {
  const config = recipe.config ?? {}
  switch (recipe.method) {
    case 'greenhouse':
      return fetchGreenhouse(requireSlug(recipe), options.etag)
    case 'lever':
      return fetchLever(requireSlug(recipe), config, options.etag)
    case 'ashby':
      return fetchAshby(requireSlug(recipe), options.etag)
    case 'workable':
      return fetchWorkable(requireSlug(recipe))
    case 'smartrecruiters':
      return fetchSmartRecruiters(requireSlug(recipe))
    case 'recruitee':
      return fetchRecruitee(requireSlug(recipe))
    case 'workday':
      return fetchWorkday(workdayConfigFrom(config, recipe.url), options.sample ? { maxRequests: SAMPLE_REQUESTS } : {})
    case 'oracle':
      return fetchOracle(oracleConfigFrom(config, recipe.url))
    case 'icims':
      return fetchIcims(requireSlug(recipe))
    case 'personio':
      return fetchPersonio(requireSlug(recipe), options.etag)
    case 'teamtailor':
      return fetchTeamtailor(requireSlug(recipe), options.etag)
    case 'breezy':
      return fetchBreezy(requireSlug(recipe), options.etag)
    case 'pinpoint':
      return fetchPinpoint(requireSlug(recipe))
    case 'bamboohr':
      return fetchBamboo(requireSlug(recipe))
    case 'gem':
      return fetchGem(requireSlug(recipe))
    case 'rippling':
      return fetchRippling(requireSlug(recipe))
    case 'hibob':
      return fetchHibob(requireSlug(recipe))
    case 'jazzhr':
      return fetchJazzhr(requireSlug(recipe))
    case 'jobvite':
      return fetchJobvite(requireSlug(recipe))
    case 'zohorecruit':
      return fetchZohoRecruit(requireSlug(recipe), typeof config.tld === 'string' ? config.tld : 'com')
    case 'paylocity':
      return fetchPaylocity(requireSlug(recipe))
    case 'keka':
      return fetchKeka(requireSlug(recipe))
    case 'successfactors':
      return fetchSuccessFactors(successFactorsConfigFrom(config, recipe.url))
    case 'wantedly':
      return fetchWantedly(requireSlug(recipe))
    case 'green':
      return fetchGreen(requireSlug(recipe))
    case 'yc':
      return fetchYc(requireSlug(recipe))
    case 'eightfold':
      return fetchEightfold(eightfoldConfigFrom(config, recipe.atsSlug))
    case 'apple':
      return fetchApple()
    case 'google':
      return fetchGoogle(googleConfigFrom(config))
    case 'amazon':
      return fetchAmazon()
    case 'jsonld': {
      const page = await fetchHtml(requireUrl(recipe))
      return fromPage(page.body, page.url, extractJsonLdJobs(page.body, page.url))
    }
    case 'html': {
      const page = await fetchHtml(requireUrl(recipe))
      const jobs = extractJsonLdJobs(page.body, page.url)
      const primary = jobs.length ? jobs : extractHtmlJobs(page.body, page.url, htmlOptionsFrom(config))
      const extra = await fetchExtraListings(config.listingUrls, page.url)
      const pagination = paginationFrom(config)
      const more = pagination
        ? await readMorePages(page.url, primary, pagination, async (u) => {
            const r = await fetchHtml(u, { retries: 1 })
            return { html: r.body, url: r.url }
          }, (h, u) => {
            const ld = extractJsonLdJobs(h, u)
            return ld.length ? ld : extractHtmlJobs(h, u, htmlOptionsFrom(config))
          })
        : { jobs: primary, complete: true }
      return fromPage(page.body, page.url, dedupeByUrl([...more.jobs, ...extra.jobs]), extra.complete && more.complete)
    }
    case 'sitemap': {
      const url = new URL(requireUrl(recipe))
      return fetchSitemapJobs(url.origin, sitemapConfigFrom(config))
    }
    case 'browser': {
      const page = await renderPage(requireUrl(recipe))
      const jsonLd = extractJsonLdJobs(page.html, page.finalUrl)
      const jobs = jsonLd.length ? jsonLd : extractHtmlJobs(page.html, page.finalUrl, htmlOptionsFrom(config))
      const pagination = paginationFrom(config)
      const more = pagination
        ? await readMorePages(page.finalUrl, jobs, pagination, async (u) => {
            const r = await renderPage(u)
            return { html: r.html, url: r.finalUrl }
          }, (h, u) => {
            const ld = extractJsonLdJobs(h, u)
            return ld.length ? ld : extractHtmlJobs(h, u, htmlOptionsFrom(config))
          })
        : { jobs, complete: true }
      return fromPage(page.html, page.finalUrl, more.jobs, !page.truncated && more.complete)
    }
    case 'llm': {
      const url = requireUrl(recipe)
      const page = config.render === false ? { html: (await fetchHtml(url)).body, finalUrl: url, truncated: false } : await renderPage(url)
      const pageHash = sha256(pageDigest(page.html, page.finalUrl).digest)
      if (config.pageHash === pageHash) return { ...fromPage(page.html, page.finalUrl, [], !page.truncated), pageHash, pageUnchanged: true }
      const jobs = await extractJobsWithLlm(page.html, page.finalUrl)
      const rule = learnLinkRule(page.html, page.finalUrl, jobs)
      const learned: Recipe | undefined = rule ? { method: config.render === false ? 'html' : 'browser', url: page.finalUrl, config: { ...rule } } : undefined
      return { ...fromPage(page.html, page.finalUrl, jobs, !page.truncated), pageHash, learned }
    }
  }
}

export interface JobDetail {
  description: string | null
  /** Location text from the job page's own JobPosting data, for listings that carry none. */
  location?: string | null
  employmentType?: string | null
  countryCode?: string | null
  workplace?: 'remote' | 'hybrid' | 'onsite' | 'unknown'
}

/**
 * Board listings for these methods don't include the job description. Enrichment has to fetch each
 * posting. Keep in sync with `describeJob` — a method listed here that falls through to `default`
 * will never get a description, then never be marked enriched.
 */
export const DETAIL_DESCRIPTION_METHODS = [
  'smartrecruiters',
  'workday',
  'oracle',
  'eightfold',
  'apple',
  'bamboohr',
  'rippling',
  'paylocity',
  'jazzhr',
  'jobvite',
  'wantedly',
  'green',
  'successfactors',
  'icims',
  'breezy',
  'yc',
  'html',
  'sitemap',
  'browser',
  'llm',
] as const satisfies readonly SourceMethod[]

export function listingOmitsDescription(method: string | null | undefined): boolean {
  return !!method && (DETAIL_DESCRIPTION_METHODS as readonly string[]).includes(method)
}

/** Fetches a single job's description for sources whose listing omits it. */
export async function describeJob(recipe: Recipe, job: { url: string; external_id: string | null }): Promise<JobDetail | null> {
  switch (recipe.method) {
    case 'smartrecruiters':
      return job.external_id ? { description: await describeSmartRecruiters(requireSlug(recipe), job.external_id) } : null
    case 'workday':
      return describeWorkday(workdayConfigFrom(recipe.config ?? {}, recipe.url), job.url)
    case 'oracle':
      return describeOracle(oracleConfigFrom(recipe.config ?? {}, recipe.url), job.url)
    case 'eightfold':
      return describeEightfold(eightfoldConfigFrom(recipe.config ?? {}, recipe.atsSlug), job.url)
    case 'apple':
      return describeApple(job.url)
    case 'bamboohr':
      return job.external_id ? describeBamboo(requireSlug(recipe), job.external_id) : null
    case 'rippling':
      return job.external_id ? describeRippling(requireSlug(recipe), job.external_id) : null
    case 'paylocity':
      return describePaylocity(job.url)
    case 'wantedly':
      return describeWantedly(job.url)
    case 'green':
      return describeGreen(job.url)
    case 'successfactors':
      return describeSuccessFactors(job.url)
    // These list jobs without descriptions, but every job page carries a JobPosting block.
    case 'icims':
    case 'breezy':
    case 'jazzhr':
    case 'jobvite':
    case 'yc':
    case 'html':
    case 'sitemap':
    case 'browser':
    case 'llm': {
      // iCIMS wraps the posting in an iframe unless asked for the framed version directly.
      const target = recipe.method === 'icims' ? `${job.url}${job.url.includes('?') ? '&' : '?'}in_iframe=1` : job.url
      const page = await fetchHtml(target, { retries: 1 })
      const [posting] = extractJsonLdJobs(page.body, page.url)
      const own: Partial<JobDetail> = posting
        ? {
            location: typeof posting.location === 'string' ? posting.location : null,
            countryCode: Array.isArray(posting.countryCodes) ? (posting.countryCodes as string[])[0] ?? null : null,
            employmentType: typeof posting.employmentType === 'string' ? posting.employmentType : null,
          }
        : {}
      if (posting?.description) return { description: String(posting.description), ...own }
      const $ = cheerio.load(page.body)
      const main = $('main').html() ?? $('article').html() ?? $('body').html()
      return { description: htmlToText(main)?.slice(0, 20_000) ?? null, ...own }
    }
    default:
      return null
  }
}
