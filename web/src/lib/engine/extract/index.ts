import * as cheerio from 'cheerio'
import { htmlToText } from '../text'
import { describeSmartRecruiters, fetchSmartRecruiters } from '../ats/smartrecruiters'
import { fetchAshby } from '../ats/ashby'
import { fetchGreenhouse } from '../ats/greenhouse'
import { fetchLever } from '../ats/lever'
import { fetchRecruitee } from '../ats/recruitee'
import { fetchWorkable } from '../ats/workable'
import { describeWorkday, fetchWorkday, workdayConfigFrom } from '../ats/workday'
import { renderPage } from '../browser'
import { ScrapeError } from '../errors'
import { fetchHtml } from '../http'
import type { ExtractResult, Recipe } from '../types'
import { extractHtmlJobs } from './html'
import { extractJsonLdJobs } from './jsonld'
import { extractJobsWithLlm } from './llm'
import { fetchSitemapJobs } from './sitemap'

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

/** Runs the recipe's extractor. Throws ScrapeError on failure; never returns invalid shapes. */
export async function runExtractor(recipe: Recipe): Promise<ExtractResult> {
  const config = recipe.config ?? {}
  switch (recipe.method) {
    case 'greenhouse':
      return fetchGreenhouse(requireSlug(recipe))
    case 'lever':
      return fetchLever(requireSlug(recipe), config)
    case 'ashby':
      return fetchAshby(requireSlug(recipe))
    case 'workable':
      return fetchWorkable(requireSlug(recipe))
    case 'smartrecruiters':
      return fetchSmartRecruiters(requireSlug(recipe))
    case 'recruitee':
      return fetchRecruitee(requireSlug(recipe))
    case 'workday':
      return fetchWorkday(workdayConfigFrom(config, recipe.url))
    case 'jsonld': {
      const page = await fetchHtml(requireUrl(recipe))
      return fromPage(page.body, page.url, extractJsonLdJobs(page.body, page.url))
    }
    case 'html': {
      const page = await fetchHtml(requireUrl(recipe))
      const jobs = extractJsonLdJobs(page.body, page.url)
      return fromPage(page.body, page.url, jobs.length ? jobs : extractHtmlJobs(page.body, page.url))
    }
    case 'sitemap': {
      const url = new URL(requireUrl(recipe))
      return fetchSitemapJobs(url.origin, typeof config.pathHint === 'string' ? config.pathHint : undefined)
    }
    case 'browser': {
      const page = await renderPage(requireUrl(recipe))
      const jsonLd = extractJsonLdJobs(page.html, page.finalUrl)
      const jobs = jsonLd.length ? jsonLd : extractHtmlJobs(page.html, page.finalUrl)
      return fromPage(page.html, page.finalUrl, jobs, !page.truncated)
    }
    case 'llm': {
      const url = requireUrl(recipe)
      const page = config.render === false ? { html: (await fetchHtml(url)).body, finalUrl: url, truncated: false } : await renderPage(url)
      return fromPage(page.html, page.finalUrl, await extractJobsWithLlm(page.html, page.finalUrl), !page.truncated)
    }
  }
}

export interface JobDetail {
  description: string | null
  employmentType?: string | null
  countryCode?: string | null
  workplace?: 'remote' | 'hybrid' | 'onsite' | 'unknown'
}

/** Fetches a single job's description for sources whose listing omits it. */
export async function describeJob(recipe: Recipe, job: { url: string; external_id: string | null }): Promise<JobDetail | null> {
  switch (recipe.method) {
    case 'smartrecruiters':
      return job.external_id ? { description: await describeSmartRecruiters(requireSlug(recipe), job.external_id) } : null
    case 'workday':
      return describeWorkday(workdayConfigFrom(recipe.config ?? {}, recipe.url), job.url)
    case 'html':
    case 'sitemap':
    case 'browser':
    case 'llm': {
      const page = await fetchHtml(job.url, { retries: 1 })
      const [posting] = extractJsonLdJobs(page.body, page.url)
      if (posting?.description) return { description: String(posting.description) }
      const $ = cheerio.load(page.body)
      const main = $('main').html() ?? $('article').html() ?? $('body').html()
      return { description: htmlToText(main)?.slice(0, 20_000) ?? null }
    }
    default:
      return null
  }
}
