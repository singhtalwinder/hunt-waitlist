import * as cheerio from 'cheerio'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel, fastModelId } from '@/lib/ai/models'
import { noteAiError, recordUsage } from '@/lib/ai/telemetry'
import { findAtsFingerprints, recipeFromFingerprint, type AtsFingerprint } from '../ats/fingerprint'
import { renderPage } from '../browser'
import { runExtractor } from '../extract'
import { extractHtmlJobs, extractOutboundDomains } from '../extract/html'
import { extractJsonLdJobs } from '../extract/jsonld'
import { fetchHtml } from '../http'
import { parseLocation, type MarketRegion } from '../location'
import { absoluteUrl, cleanText, htmlToText, normalizeUrl, rootDomain } from '../text'
import { emptyJob, type RawJob, type Recipe } from '../types'
import { validateJobs } from '../validate'
import { vendorWebsite } from './board-evidence'
import { dominantJobPrefix } from './urls'

/**
 * AI-guided job discovery for companies whose job pages the rules can't find.
 *
 * The model is used to *learn how to scrape a site once*: which page lists the jobs, what a job link
 * looks like, and what a job page says about location. The result is a plain recipe the normal scraper
 * runs without AI. Every URL the model names must appear on a page we actually fetched, so it cannot
 * invent jobs.
 */

// gemini-3.5-flash-lite, standard tier, USD per token.
const PRICE_IN = 0.3 / 1e6
const PRICE_OUT = 2.5 / 1e6

const MAX_HOPS = 4
const SAMPLE_DETAILS = 4
const HOP_TEXT_CHARS = 2500
const HOP_MAX_CHARS = 14_000
const LIST_MAX_CHARS = 36_000
const DETAIL_TEXT_CHARS = 6000

export interface AgentUsage {
  calls: number
  inputTokens: number
  outputTokens: number
  costUsd: number
}

export interface AgentStep {
  kind: 'hop' | 'listing' | 'detail' | 'note'
  url: string
  rendered?: boolean
  detail: string
}

export interface DetailSample {
  url: string
  isJobPosting: boolean
  title: string | null
  location: string | null
  countryCode: string | null
  employmentType: string | null
  source: 'jsonld' | 'llm'
}

export interface AgentOutcome {
  /** `found`: a listing page with jobs. `ats`: the site hands off to a known ATS. `none`: gave up. */
  status: 'found' | 'ats' | 'none'
  reason: string
  listingUrl: string | null
  rendered: boolean
  /** Jobs read off the listing page(s), with title, url and whatever location the list shows. */
  jobs: RawJob[]
  extractedBy: 'jsonld' | 'html' | 'html+llm' | 'llm' | null
  /** Path above the job slug, e.g. "/jobs/vacancies". Lets the scraper re-find jobs with no AI. */
  jobPathPrefix: string | null
  /** The list says there are more pages than we read. */
  paginated: boolean
  nextPageUrl: string | null
  approxTotal: number | null
  samples: DetailSample[]
  /** Sampled links in the final list that are not job postings. 0 means every sample was a real job. */
  sampleNoise: number
  ats: AtsFingerprint | null
  /** Jobs the ATS board returned when the recipe was proven, for `ats` outcomes. */
  atsJobs: number | null
  /** A recipe the scraper can run. Null unless status is `found` or `ats`. */
  recipe: Recipe | null
  /** `rules` runs with no AI. `llm` means no rule reproduced the AI's list, so a model must read the page every scrape. */
  recipeKind: 'rules' | 'llm' | 'ats' | null
  /** How well the rule recipe reproduces what the AI read off the page (1 = identical). */
  recipeCheck: { precision: number; recall: number; jobs: number } | null
  /** Market region the sampled job pages point to, for when the list itself carries no locations. */
  region: MarketRegion | null
  trail: AgentStep[]
  usage: AgentUsage
  /** Links to other companies seen on the pages visited, for network expansion. */
  outboundHosts: string[]
}

export interface AgentInput {
  name: string
  domain: string
  startUrl: string
  /** Let Chromium render pages that come back empty over plain HTTP. */
  allowBrowser?: boolean
}

class Meter {
  usage: AgentUsage = { calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }
  add(input: number | undefined, output: number | undefined) {
    this.usage.calls += 1
    this.usage.inputTokens += input ?? 0
    this.usage.outputTokens += output ?? 0
    this.usage.costUsd = this.usage.inputTokens * PRICE_IN + this.usage.outputTokens * PRICE_OUT
  }
}

async function ask<T>(meter: Meter, schema: z.ZodType<T>, prompt: string): Promise<T> {
  try {
    const result = await generateText({ model: fastModel(), output: Output.object({ schema }), temperature: 0, prompt })
    meter.add(result.usage?.inputTokens, result.usage?.outputTokens)
    recordUsage('agent', { input: result.usage?.inputTokens, output: result.usage?.outputTokens })
    return result.output as T
  } catch (err) {
    noteAiError(err)
    throw err
  }
}

interface LoadedPage {
  html: string
  url: string
  rendered: boolean
}

async function plainLoad(url: string): Promise<LoadedPage | null> {
  try {
    const res = await fetchHtml(url, { retries: 1, timeoutMs: 20_000 })
    return { html: res.body, url: res.url, rendered: false }
  } catch {
    return null
  }
}

async function renderLoad(url: string): Promise<LoadedPage | null> {
  try {
    const page = await renderPage(url)
    return { html: page.html, url: page.finalUrl, rendered: true }
  } catch {
    return null
  }
}

const CAREER_HINT = /career|job|vacanc|opening|position|hiring|join|work(ing)?[-\s]?(with|for|at)|opportunit|recruit|talent|employ|search/i

interface Digest {
  text: string
  links: Map<string, { url: string; text: string }>
  linkCount: number
}

/** Page text plus a link list with careers-looking links first, so footer links survive the size cap. */
function hopDigest(html: string, pageUrl: string, maxChars: number, textChars: number): Digest {
  const $ = cheerio.load(html)
  $('script, style, noscript, svg, iframe, template').remove()
  const links = new Map<string, { url: string; text: string }>()
  const entries: { line: string; score: number }[] = []
  $('a[href]').each((_, el) => {
    const url = absoluteUrl($(el).attr('href') ?? '', pageUrl)
    if (!url || /^(mailto|tel|javascript):/i.test(url)) return
    const text = cleanText($(el).text() || $(el).attr('aria-label'), 120) ?? ''
    const key = normalizeUrl(url)
    if (links.has(key)) return
    links.set(key, { url, text })
    const score = (CAREER_HINT.test(url) ? 2 : 0) + (CAREER_HINT.test(text) ? 2 : 0)
    entries.push({ line: `- [${text || '(no text)'}](${url})`, score })
  })
  entries.sort((a, b) => b.score - a.score)
  const body = cleanText($('main').text() || $('body').text(), textChars) ?? ''
  let out = `PAGE TEXT:\n${body}\n\nLINKS:\n`
  for (const e of entries) {
    if (out.length + e.line.length + 1 > maxChars) break
    out += `${e.line}\n`
  }
  return { text: out, links, linkCount: links.size }
}

function resolveListed(links: Digest['links'], raw: string | null | undefined, base: string): string | null {
  if (!raw) return null
  const abs = absoluteUrl(raw, base)
  if (!abs) return null
  return links.get(normalizeUrl(abs))?.url ?? null
}

const hopSchema = z.object({
  decision: z.enum(['listing', 'follow', 'none']),
  url: z.string().nullable(),
  reason: z.string(),
})

const listingSchema = z.object({
  // No .max(): Gemini rejects schemas with large array bounds ("too many states"). Capped in code instead.
  jobs: z.array(z.object({ title: z.string(), url: z.string(), location: z.string().nullable(), department: z.string().nullable() })),
  nextPageUrl: z.string().nullable(),
  approxTotalJobs: z.number().nullable(),
})

const detailSchema = z.object({
  isJobPosting: z.boolean(),
  title: z.string().nullable(),
  location: z.string().nullable(),
  countryCode: z.string().nullable(),
  employmentType: z.string().nullable(),
})

function hopPrompt(input: AgentInput, page: LoadedPage, digest: Digest, visited: string[]): string {
  return [
    `You are finding the open job postings of "${input.name}" (${input.domain}).`,
    `You are on: ${page.url}`,
    '',
    'Decide one of:',
    '- "listing": THIS page lists several individual open jobs (each a title linking to its own job page), including a job search/results page.',
    '- "follow": this page does not list jobs, but one of the LINKS below most likely leads to the list of open jobs (careers, vacancies, "view open roles", "search jobs", "current openings"). Put that URL, copied exactly from LINKS, in "url".',
    '- "none": no jobs here and no promising link.',
    '',
    'Prefer the link that reaches the full list of individual jobs over department, benefits, culture, or single-job pages. A different domain (for example a careers subdomain) is fine.',
    `Already visited (do not pick these): ${visited.join(', ') || 'none'}`,
    '',
    digest.text,
  ].join('\n')
}

function listingPrompt(input: AgentInput, page: LoadedPage, digest: Digest): string {
  return [
    `This is a job list page for "${input.name}": ${page.url}`,
    'Return every individual job opening listed. Use the exact URL from LINKS for each job, and the location shown next to it if any (otherwise null).',
    'Skip navigation, filters, department pages, "apply" buttons without a job, and blog or news links.',
    'If the list is paginated, put the exact URL of the NEXT page of results (from LINKS) in nextPageUrl, otherwise null.',
    'If the page states how many jobs there are in total, put that number in approxTotalJobs, otherwise null.',
    '',
    digest.text,
  ].join('\n')
}

function detailPrompt(url: string, text: string): string {
  return [
    `Page: ${url}`,
    'Is this a single job posting page? If yes, return its title, the work location exactly as written (city, region, country, or "Remote"), the 2-letter ISO country code if you can tell, and the employment type (full-time, part-time, contract...).',
    'Use null for anything the page does not state. Do not guess.',
    '',
    text,
  ].join('\n')
}

function toRaw(job: { title: string; url: string; location: string | null; department: string | null }, links: Digest['links'], base: string): RawJob | null {
  const url = resolveListed(links, job.url, base)
  if (!url) return null
  return emptyJob({ url, title: cleanText(job.title, 300), location: cleanText(job.location, 300), department: cleanText(job.department, 200) })
}

function dedupe(jobs: RawJob[]): RawJob[] {
  const seen = new Set<string>()
  return jobs.filter((j) => {
    const key = normalizeUrl(String(j.url ?? ''))
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** A list this long is believed on its link pattern alone. Shorter ones must prove every job (see `smallListTrusted`). */
export const MIN_JOBS = 3

/**
 * Small employers often have one or two openings, and a list that short is also what nav links and marketing
 * pages look like. So a list under `MIN_JOBS` is accepted only when every one of its jobs was opened and read as
 * a real posting: no job left unchecked, none that turned out not to be one.
 */
export function smallListTrusted(jobCount: number, sampled: { isJobPosting: boolean }[]): boolean {
  if (jobCount >= MIN_JOBS) return true
  if (jobCount === 0) return false
  return sampled.length >= jobCount && sampled.every((s) => s.isJobPosting)
}

function pickSamples(jobs: RawJob[], n: number): string[] {
  const urls = jobs.map((j) => String(j.url))
  if (urls.length <= n) return urls
  const step = (urls.length - 1) / (n - 1)
  return [...new Set(Array.from({ length: n }, (_, i) => urls[Math.round(i * step)]))]
}

async function readDetail(meter: Meter, url: string, rendered: boolean, useLlm = true): Promise<DetailSample | null> {
  let page = await plainLoad(url)
  const thin = (p: LoadedPage | null) => !p || (htmlToText(p.html)?.length ?? 0) < 400
  if (thin(page) && rendered) page = (await renderLoad(url)) ?? page
  if (!page) return null

  const [posting] = extractJsonLdJobs(page.html, page.url)
  if (posting?.title) {
    return {
      url,
      isJobPosting: true,
      title: String(posting.title),
      location: (posting.location as string | null) ?? null,
      countryCode: Array.isArray(posting.countryCodes) ? ((posting.countryCodes as string[])[0] ?? null) : null,
      employmentType: (posting.employmentType as string | null) ?? null,
      source: 'jsonld',
    }
  }
  if (!useLlm) return null
  const $ = cheerio.load(page.html)
  $('script, style, noscript, svg, header nav, footer').remove()
  const text = cleanText($('main').text() || $('body').text(), DETAIL_TEXT_CHARS) ?? ''
  if (text.length < 80) return { url, isJobPosting: false, title: null, location: null, countryCode: null, employmentType: null, source: 'llm' }
  const out = await ask(meter, detailSchema, detailPrompt(page.url, text))
  return {
    url,
    isJobPosting: out.isJobPosting,
    title: cleanText(out.title, 300),
    location: cleanText(out.location, 300),
    countryCode: out.countryCode && /^[A-Za-z]{2}$/.test(out.countryCode) ? out.countryCode.toUpperCase() : null,
    employmentType: cleanText(out.employmentType, 100),
    source: 'llm',
  }
}

async function proveRecipe(recipe: Recipe): Promise<number | null> {
  try {
    const n = validateJobs((await runExtractor(recipe)).jobs).valid.length
    return n > 0 ? n : null
  } catch {
    return null
  }
}

function inferRegion(samples: DetailSample[]): MarketRegion | null {
  const counts = new Map<MarketRegion, number>()
  for (const s of samples) {
    if (!s.isJobPosting || (!s.location && !s.countryCode)) continue
    for (const r of parseLocation(s.location, { countryCodes: s.countryCode ? [s.countryCode] : [] }).regions) counts.set(r, (counts.get(r) ?? 0) + 1)
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])
  return top?.[0] ?? null
}

/**
 * Reads a few job pages for where the jobs are. Free when the pages carry JobPosting data; the model
 * reads them only if `useLlm` is set and AI is configured.
 */
export async function sampleJobRegion(urls: string[], options: { rendered?: boolean; useLlm?: boolean } = {}): Promise<{ region: MarketRegion | null; samples: DetailSample[]; usage: AgentUsage }> {
  const meter = new Meter()
  const useLlm = !!options.useLlm && aiConfigured()
  const picked = pickSamples(urls.map((u) => emptyJob({ url: u })), SAMPLE_DETAILS)
  const read = await Promise.all(picked.map((u) => readDetail(meter, u, !!options.rendered, useLlm).catch(() => null)))
  const samples = read.filter((x): x is DetailSample => x !== null)
  return { region: inferRegion(samples), samples, usage: meter.usage }
}

/** Share of a few sampled URLs that are real job postings (free when they carry JobPosting data). */
async function realShare(meter: Meter, urls: string[], rendered: boolean, n = 4): Promise<{ share: number; checked: number }> {
  const read = await Promise.all(pickSamples(urls.map((u) => emptyJob({ url: u })), n).map((u) => readDetail(meter, u, rendered).catch(() => null)))
  const checked = read.filter((x): x is DetailSample => x !== null)
  return { share: checked.length ? checked.filter((x) => x.isJobPosting).length / checked.length : 0, checked: checked.length }
}

/** The query parameter that changed between a list page and its "next" link, as a pagination rule the scraper can follow. */
export function derivePagination(listUrl: string, nextUrl: string | null): Record<string, unknown> | null {
  if (!nextUrl) return null
  try {
    const a = new URL(listUrl)
    const b = new URL(nextUrl)
    for (const [key, value] of b.searchParams) {
      if (a.searchParams.get(key) === value || !/^\d+$/.test(value)) continue
      const n = Number(value)
      if (/(start|offset|from|skip)/i.test(key) && n > 1) return { pageParam: key, pageStyle: 'offset', pageStep: n }
      if (/^(page|p|pg|pageno|pagenumber|paged)$/i.test(key)) return { pageParam: key, pageStyle: 'page', pageStart: n - 1 }
    }
  } catch {
    // An unparseable next link just means no pagination rule.
  }
  return null
}

interface RecipeChoice {
  recipe: Recipe
  kind: 'rules' | 'llm'
  check: { precision: number; recall: number; jobs: number }
}

/**
 * Picks a rule recipe only if running it on the page reproduces the AI's list. A path prefix that also
 * matches navigation pages (Cambridge: "/jobs" matched 262 links for 94 jobs) is rejected, then tightened
 * with a slug pattern, and if nothing fits the recipe falls back to having a model read the page.
 */
async function chooseRecipe(meter: Meter, page: LoadedPage, aiJobs: RawJob[], prefix: string | null, requireSlug: string | null): Promise<RecipeChoice> {
  const aiKeys = new Set(aiJobs.map((j) => normalizeUrl(String(j.url))))
  const method = page.rendered ? 'browser' : 'html'
  const run = (config: Record<string, unknown>) => {
    const ld = extractJsonLdJobs(page.html, page.url)
    const options = config.jobPathPrefix ? { jobPathPrefix: String(config.jobPathPrefix), jobSlugPattern: config.jobSlugPattern as string | undefined } : {}
    const found = validateJobs(ld.length ? ld : extractHtmlJobs(page.html, page.url, options)).valid
    const keys = found.map((j) => normalizeUrl(j.url))
    const hit = keys.filter((k) => aiKeys.has(k)).length
    return { config, urls: found.map((j) => j.url), keys, jobs: keys.length, precision: keys.length ? hit / keys.length : 0, recall: aiKeys.size ? hit / aiKeys.size : 0 }
  }
  const slugs = aiJobs.map((j) => new URL(String(j.url)).pathname.split('/').filter(Boolean).pop() ?? '')
  const idLike = slugs.filter((x) => /\d{3,}/.test(x)).length >= slugs.length * 0.9
  // A slug rule learned from non-job samples is mandatory: the unfiltered candidates are the ones that matched them.
  const candidates: Record<string, unknown>[] = requireSlug ? [] : [{}]
  // Slugs with two parts ("/job/Madison-Director-Marketing/1454467933/") have no common parent path; fall back to the first segment.
  const first = (() => {
    const counts = new Map<string, number>()
    for (const j of aiJobs) {
      const seg = new URL(String(j.url)).pathname.split('/').filter(Boolean)[0]
      if (seg) counts.set(seg, (counts.get(seg) ?? 0) + 1)
    }
    const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])
    return top && top[1] >= aiJobs.length * 0.8 ? `/${top[0]}` : null
  })()
  const prefixes = [...new Set([prefix, first].filter((x): x is string => !!x))]
  if (!requireSlug) for (const pf of prefixes) candidates.push({ jobPathPrefix: pf })
  if (requireSlug || idLike) for (const pf of prefixes) candidates.push({ jobPathPrefix: pf, jobSlugPattern: requireSlug ?? '\\d{3,}' })

  let best: ReturnType<typeof run> | null = null
  for (const config of candidates) {
    const r = run(config)
    if (!best || r.precision + r.recall > best.precision + best.recall) best = r
    if (r.recall < 0.8) continue
    if (r.precision >= 0.85) return { recipe: { method, url: page.url, config }, kind: 'rules', check: { precision: r.precision, recall: r.recall, jobs: r.jobs } }
    // Finding more than the AI listed is fine if the extras are real jobs (the AI list can be limited by the same
    // title guesses the rules use). Check a few of them.
    const extras = r.urls.filter((u) => !aiKeys.has(normalizeUrl(u)))
    const { share: realShareOfExtras, checked } = await realShare(meter, extras, page.rendered)
    if (checked >= 3 && realShareOfExtras >= 0.75) {
      return { recipe: { method, url: page.url, config }, kind: 'rules', check: { precision: 1 - (1 - realShareOfExtras) * (extras.length / r.jobs), recall: r.recall, jobs: r.jobs } }
    }
  }
  return {
    recipe: { method: 'llm', url: page.url, config: { render: page.rendered } },
    kind: 'llm',
    check: { precision: best?.precision ?? 0, recall: best?.recall ?? 0, jobs: best?.jobs ?? 0 },
  }
}

/** Walks from a start page to the page that lists jobs, reads it, and samples a few job pages. */
export async function discoverJobsWithAgent(input: AgentInput): Promise<AgentOutcome> {
  if (!aiConfigured()) throw new Error('AI discovery requires GOOGLE_GENERATIVE_AI_API_KEY')
  const meter = new Meter()
  const trail: AgentStep[] = []
  const outbound = new Set<string>()
  const visited: string[] = []
  const finish = (partial: Partial<AgentOutcome> & Pick<AgentOutcome, 'status' | 'reason'>): AgentOutcome => ({
    listingUrl: null,
    rendered: false,
    jobs: [],
    extractedBy: null,
    jobPathPrefix: null,
    paginated: false,
    nextPageUrl: null,
    approxTotal: null,
    samples: [],
    sampleNoise: 0,
    ats: null,
    atsJobs: null,
    recipe: null,
    recipeKind: null,
    recipeCheck: null,
    region: null,
    trail,
    usage: meter.usage,
    outboundHosts: [...outbound],
    ...partial,
  })

  /** Plain fetch first; Chromium when the page has almost no links (a JavaScript shell). */
  const load = async (url: string, force = false): Promise<LoadedPage | null> => {
    let page = force ? null : await plainLoad(url)
    if (page && hopDigest(page.html, page.url, 4000, 200).linkCount >= 12) return page
    if (input.allowBrowser) page = (await renderLoad(url)) ?? page
    return page
  }

  let next: string | null = input.startUrl
  for (let hop = 0; hop < MAX_HOPS && next; hop++) {
    const page = await load(next)
    visited.push(next)
    if (!page) {
      trail.push({ kind: 'note', url: next, detail: 'could not load' })
      return finish({ status: 'none', reason: `Could not load ${next}` })
    }

    for (const o of extractOutboundDomains(page.html, page.url)) outbound.add(o.domain)
    // A linked ATS board is only believed once it returns jobs. The first match is not always a real board.
    for (const ats of findAtsFingerprints(`${page.url}\n${page.html}`).slice(0, 4)) {
      const recipe = recipeFromFingerprint(ats)
      // A page that links to some YC company's jobs is not that company's careers page unless YC says the website is this one.
      if (ats.method === 'yc' && (await vendorWebsite(recipe)) !== (rootDomain(input.domain) ?? input.domain.toLowerCase())) {
        trail.push({ kind: 'note', url: page.url, rendered: page.rendered, detail: `ATS link ${ats.method}:${ats.slug} → not this company's page; ignored` })
        continue
      }
      const jobs = await proveRecipe(recipe)
      trail.push({ kind: 'note', url: page.url, rendered: page.rendered, detail: `ATS link ${ats.method}:${ats.slug} → ${jobs ?? 'failed'}` })
      if (jobs) return finish({ status: 'ats', reason: `${jobs} jobs on ${ats.method}:${ats.slug}`, ats, atsJobs: jobs, recipe, recipeKind: 'ats', listingUrl: page.url, rendered: page.rendered })
    }
    // Linked from the company's own site but not readable from here (blocked, or no openings right now): still the right recipe.
    const linked = findAtsFingerprints(`${page.url}\n${page.html}`).filter((f) => f.method !== 'yc')[0]
    if (linked) return finish({ status: 'ats', reason: `${linked.method}:${linked.slug} is linked but returned no jobs (blocked or empty)`, ats: linked, atsJobs: 0, recipe: recipeFromFingerprint(linked), recipeKind: 'ats', listingUrl: page.url, rendered: page.rendered })

    const digest = hopDigest(page.html, page.url, HOP_MAX_CHARS, HOP_TEXT_CHARS)
    const step = await ask(meter, hopSchema, hopPrompt(input, page, digest, visited))
    const target = step.decision === 'follow' ? resolveListed(digest.links, step.url, page.url) : null
    trail.push({ kind: 'hop', url: page.url, rendered: page.rendered, detail: `${step.decision}${target ? ` → ${target}` : ''}: ${step.reason}` })

    if (step.decision === 'listing') return readListing(input, page, meter, trail, finish)
    if (step.decision === 'follow' && target && !visited.includes(target)) {
      next = target
      continue
    }
    return finish({ status: 'none', reason: step.decision === 'follow' ? `Model chose a link that is not on the page: ${step.url}` : step.reason })
  }
  return finish({ status: 'none', reason: `No jobs list within ${MAX_HOPS} pages` })
}

async function readListing(
  input: AgentInput,
  start: LoadedPage,
  meter: Meter,
  trail: AgentStep[],
  finish: (p: Partial<AgentOutcome> & Pick<AgentOutcome, 'status' | 'reason'>) => AgentOutcome,
): Promise<AgentOutcome> {
  let page = start
  const readWithModel = async (p: LoadedPage) => {
    const digest = hopDigest(p.html, p.url, LIST_MAX_CHARS, LIST_MAX_CHARS / 3)
    const out = await ask(meter, listingSchema, listingPrompt(input, p, digest))
    const jobs = out.jobs.slice(0, 500).flatMap((j) => toRaw(j, digest.links, p.url) ?? [])
    return { jobs, next: resolveListed(digest.links, out.nextPageUrl, p.url), total: out.approxTotalJobs }
  }
  const readOnce = async (p: LoadedPage) => {
    // Free extractors first: structured data, then job-looking links.
    const jsonLd = validateJobs(extractJsonLdJobs(p.html, p.url)).valid
    // Structured postings are proof on their own; a list shorter than `MIN_JOBS` still has to pass `smallListTrusted` below.
    if (jsonLd.length >= 1) return { jobs: jsonLd as unknown as RawJob[], by: 'jsonld' as const, next: null, total: null }
    const html = validateJobs(extractHtmlJobs(p.html, p.url)).valid as unknown as RawJob[]
    if (html.length >= 3) {
      // The link heuristics can miss jobs whose titles they don't recognise. One model read shows what they missed;
      // the extras are kept only if sampled pages prove they are real postings.
      const probe = await readWithModel(p).catch(() => null)
      if (!probe) return { jobs: html, by: 'html' as const, next: null, total: null }
      const have = new Set(html.map((j) => normalizeUrl(String(j.url))))
      const extras = probe.jobs.filter((j) => !have.has(normalizeUrl(String(j.url))))
      if (extras.length >= 3) {
        const { share, checked } = await realShare(meter, extras.map((j) => String(j.url)), p.rendered)
        trail.push({ kind: 'note', url: p.url, detail: `model read found ${extras.length} jobs the link rules missed; ${Math.round(share * 100)}% of ${checked} sampled are real` })
        if (checked >= 3 && share >= 0.75) return { jobs: [...html, ...extras], by: 'html+llm' as const, next: probe.next, total: probe.total }
      }
      return { jobs: html, by: 'html' as const, next: probe.next, total: probe.total }
    }
    const model = await readWithModel(p)
    return { jobs: model.jobs, by: 'llm' as const, next: model.next, total: model.total }
  }

  let read = await readOnce(page)
  // A plain-HTTP page can be a shell that only shows jobs once rendered.
  if (read.jobs.length < 3 && !page.rendered && input.allowBrowser) {
    const rendered = await renderLoad(page.url)
    if (rendered) {
      page = rendered
      read = await readOnce(page)
    }
  }
  trail.push({ kind: 'listing', url: page.url, rendered: page.rendered, detail: `${read.jobs.length} jobs via ${read.by}${read.next ? `, next page ${read.next}` : ''}${read.total ? `, page says ${read.total} total` : ''}` })
  if (read.jobs.length < 1) return finish({ status: 'none', reason: `Listing page ${page.url} yielded ${read.jobs.length} jobs`, listingUrl: page.url, rendered: page.rendered })

  let jobs = dedupe(read.jobs)
  const sampled = await Promise.all(pickSamples(jobs, SAMPLE_DETAILS).map((u) => readDetail(meter, u, page.rendered).catch(() => null)))
  const samples = sampled.filter((x): x is DetailSample => x !== null)
  for (const x of samples) trail.push({ kind: 'detail', url: x.url, detail: `${x.isJobPosting ? 'job' : 'NOT a job'} via ${x.source}: ${x.title ?? '?'} | ${x.location ?? 'no location'}${x.countryCode ? ` (${x.countryCode})` : ''}` })

  const real = samples.filter((x) => x.isJobPosting)
  const fake = samples.filter((x) => !x.isJobPosting)
  if (jobs.length < MIN_JOBS && !smallListTrusted(jobs.length, samples)) {
    return finish({ status: 'none', reason: `Listing page ${page.url} yielded only ${jobs.length} job${jobs.length === 1 ? '' : 's'}, not all confirmed as postings`, listingUrl: page.url, rendered: page.rendered, jobs, extractedBy: read.by, samples, sampleNoise: fake.length })
  }
  if (samples.length && real.length === 0) {
    return finish({ status: 'none', reason: 'Sampled job links are not job postings', listingUrl: page.url, rendered: page.rendered, jobs, extractedBy: read.by, samples, sampleNoise: fake.length })
  }

  // Non-job pages in the list (nav, benefits, "working at...") look alike to a regex. When samples show a
  // difference we can state as a rule (real jobs carry a reference number), apply it to the whole list.
  const lastSegment = (u: string) => new URL(u).pathname.split('/').filter(Boolean).pop() ?? ''
  let slugRule: string | null = null
  if (fake.length) {
    const fakeUrls = new Set(fake.map((x) => normalizeUrl(x.url)))
    jobs = jobs.filter((j) => !fakeUrls.has(normalizeUrl(String(j.url))))
    for (const re of [/\d{3,}/]) {
      if (real.every((x) => re.test(lastSegment(x.url))) && !fake.some((x) => re.test(lastSegment(x.url)))) {
        slugRule = re.source
        jobs = jobs.filter((j) => re.test(lastSegment(String(j.url))))
        trail.push({ kind: 'note', url: page.url, detail: `${fake.length} sampled link(s) were not jobs; real jobs end in a reference number, so ${jobs.length} links kept` })
        break
      }
    }
  }
  if (jobs.length < MIN_JOBS && !(fake.length === 0 && smallListTrusted(jobs.length, samples))) {
    return finish({ status: 'none', reason: `Only ${jobs.length} jobs left after removing non-job links`, listingUrl: page.url, rendered: page.rendered, samples, sampleNoise: fake.length })
  }
  const prefix = dominantJobPrefix(jobs.map((j) => String(j.url)), 0.7)?.prefix ?? null

  const choice = await chooseRecipe(meter, page, jobs, prefix, slugRule)
  const pagination = choice.kind === 'rules' ? derivePagination(page.url, read.next) : null
  if (pagination && choice.recipe.config) Object.assign(choice.recipe.config, pagination)
  if (read.next && !pagination) trail.push({ kind: 'note', url: page.url, detail: `list continues at ${read.next} but no pagination rule could be derived` })
  trail.push({ kind: 'note', url: page.url, detail: `recipe ${choice.kind}: precision ${choice.check.precision.toFixed(2)}, recall ${choice.check.recall.toFixed(2)} (${choice.check.jobs} found by rules)` })
  return finish({
    status: 'found',
    reason: `${jobs.length} jobs on ${page.url}`,
    listingUrl: page.url,
    rendered: page.rendered,
    jobs,
    extractedBy: read.by,
    jobPathPrefix: prefix,
    // Unpaginated-but-incomplete only: a derived pagination rule (or a rule recipe that already finds them all) covers the rest.
    paginated: !pagination && ((!!read.next) || (!!read.total && choice.check.jobs < read.total * 0.9)),
    nextPageUrl: read.next,
    approxTotal: read.total,
    samples,
    sampleNoise: slugRule ? 0 : fake.length,
    recipe: choice.recipe,
    recipeKind: choice.kind,
    recipeCheck: choice.check,
    region: inferRegion(samples),
  })
}

export const AGENT_MODEL = fastModelId
