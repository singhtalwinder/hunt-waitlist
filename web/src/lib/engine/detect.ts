import { aiConfigured } from '@/lib/ai/models'
import type { Update } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { findAtsFingerprints, recipeFromFingerprint, type AtsFingerprint } from './ats/fingerprint'
import { greenhouseBoardName } from './ats/greenhouse'
import { renderPage } from './browser'
import { discoverJobsWithAgent } from './discovery/agent'
import { runExtractor } from './extract'
import { CAREERS_LINK, discoverCareersSurface, tryFetch, expandWithSitemap, listingPages, type CareersSurface, type DiscoveredPage } from './discovery/careers'
import { listingScore } from './discovery/urls'
import { extractHtmlJobs, extractLinks } from './extract/html'
import { employerEvidence, extractJsonLdJobs, jsonLdEmployerNames } from './extract/jsonld'
import { extractJobsWithLlm } from './extract/llm'
import { mapLimit } from './http'
import { withoutListState } from './list-state'
import type { MarketRegion } from './location'
import { rootDomain } from './text'
import { checkBoardBelongs } from './discovery/board-check'
import { confirmBoardOwner } from './discovery/board-evidence'
import { isAtsMethod, type AtsMethod, type ExtractedJob, type Recipe } from './types'
import { validateJobs } from './validate'

export interface DetectInput {
  name: string
  domain: string
  website?: string | null
  careersUrl?: string | null
  /**
   * A recipe a discovery source already suggested (e.g. an ATS board from a job listing). It is
   * proven like any other candidate and tried before guessing slugs.
   */
  hint?: Recipe | null
}

/** What `detectSource` writes as evidence for a board linked from the company's site that could not be read. */
export const UNREADABLE_BOARD_EVIDENCE = 'ATS linked from the company site'
/** The verdict for it. Starts like the generic one so the admin queue lists it with the unreadable boards. */
export const UNREADABLE_BOARD_REASON = 'No readable job source: the board is linked from the site but could not be read (blocked or failing)'

export interface DetectOptions {
  /** Headless Chromium is only available on the browser machine. */
  allowBrowser?: boolean
  allowLlm?: boolean
  /** Guess ATS slugs from the company name when nothing is linked from the site. */
  allowSlugProbe?: boolean
  /**
   * Let an AI-guided agent find the jobs list when the rules can't, or only produce a weak guess. Costs a
   * fraction of a cent per company and needs `allowBrowser` for JavaScript-rendered sites.
   */
  allowAgent?: boolean
}

export interface Detection {
  recipe: Recipe
  /** 0.9 linked from the company's own site and verified; 0.5 a guessed slug that happened to exist. */
  confidence: number
  jobsFound: number
  careersUrl: string | null
  evidence: string
  /** Market region read from sampled job pages, for lists that carry no locations of their own. */
  region?: MarketRegion | null
}

export interface DetectReport {
  detection: Detection | null
  attempts: string[]
  /** Raw homepage/careers HTML, reused by discovery for outbound links. */
  pages: { url: string; html: string }[]
  /** Careers and job-list pages found on the way, for storage next to the recipe. */
  discoveredPages: DiscoveredPage[]
  /** Set when the site's postings name many other employers: it is a job board, not an employer. `detection` is then null. */
  notEmployer?: string
}

/** An HTML job list shorter than this may be only the first page of a longer list. */
const PARTIAL_LISTING_JOBS = 25
const MIN_SITEMAP_ADVANTAGE = 20
const SAMPLE_JOB_PAGES = 3
/** JobPosting data on the company's own site that names the company as the employer needs no one to confirm whose it is. */
const JSONLD_OWN_CONFIDENCE = 0.9
const JSONLD_CONFIDENCE = 0.8
/**
 * Guessable by company name alone. Workday, Oracle and iCIMS need a tenant/site we can't guess.
 * Workable is omitted: `apply.workable.com` is globally paced, so probing it from evaluation stalls
 * every other candidate behind 429s. Common Crawl already lists every Workable board.
 */
export const SLUG_PROBE_METHODS: AtsMethod[] = ['greenhouse', 'lever', 'ashby', 'recruitee', 'smartrecruiters', 'personio', 'teamtailor', 'breezy', 'pinpoint', 'bamboohr']

/** Runs a candidate recipe for real: the valid jobs it found, or null and why it failed. */
async function proveDetailed(recipe: Recipe): Promise<{ jobs: ExtractedJob[] | null; error: string | null }> {
  try {
    const result = await runExtractor(recipe, { sample: true })
    return { jobs: validateJobs(result.jobs).valid, error: null }
  } catch (err) {
    return { jobs: null, error: String((err as Error)?.message ?? err).slice(0, 120) }
  }
}

async function proveJobs(recipe: Recipe): Promise<ExtractedJob[] | null> {
  return (await proveDetailed(recipe)).jobs
}

/** Runs a candidate recipe for real; detection only ever returns recipes that just worked. */
async function prove(recipe: Recipe): Promise<number | null> {
  return (await proveJobs(recipe))?.length ?? null
}

export function slugCandidates(name: string, domain: string): string[] {
  const label = (rootDomain(domain) ?? domain).split('.')[0]
  const base = name
    .toLowerCase()
    .replace(/\b(inc|ltd|llc|gmbh|plc|limited|corp|corporation|co|ag|sa|bv|ab|technologies|labs|hq)\b\.?/g, '')
    .trim()
  const out = [label, base.replace(/[^a-z0-9]/g, ''), base.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')]
  return [...new Set(out.filter((s) => s.length >= 2))]
}

function nameMatches(boardName: string | null, companyName: string): boolean {
  if (!boardName) return false
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const a = norm(boardName)
  const b = norm(companyName)
  return a.includes(b) || b.includes(a)
}

/** Vendors whose pages are linked from sites that merely mention a company (a "Backed by Y Combinator" badge), so a link alone proves nothing. */
const NEEDS_OWNER_CHECK: readonly string[] = ['yc']

async function bestFingerprint(fingerprints: AtsFingerprint[], attempts: string[], company?: { domain: string }): Promise<Detection | null> {
  let fallback: Detection | null = null
  for (const fp of fingerprints.slice(0, 6)) {
    const recipe = recipeFromFingerprint(fp)
    const { jobs: found, error } = await proveDetailed(recipe)
    const jobs = found?.length ?? null
    attempts.push(`fingerprint ${fp.method}:${fp.slug} → ${jobs === null ? `failed (${error})` : `${jobs} jobs`}`)
    if (jobs === null) continue
    if (company && NEEDS_OWNER_CHECK.includes(fp.method)) {
      const owner = await confirmBoardOwner(recipe, company, found ?? [])
      attempts.push(`fingerprint ${fp.method}:${fp.slug} ${owner ? `belongs to this company: ${owner}` : 'not shown to belong to this company; ignored'}`)
      if (!owner) continue
    }
    const detection: Detection = {
      recipe,
      confidence: jobs > 0 ? 0.9 : 0.75,
      jobsFound: jobs,
      careersUrl: null,
      evidence: `Linked from site: ${fp.url}`,
    }
    if (jobs > 0) return detection
    fallback ??= detection
  }
  return fallback
}

/** Pages whose HTML lists jobs, as a recipe: the biggest page, plus other big pages when together they find more. */
async function htmlRecipeFor(surface: CareersSurface): Promise<{ recipe: Recipe; jobs: number } | null> {
  const [best, ...others] = listingPages(surface)
  if (!best) return null
  const counts = new Map(surface.pages.map((p) => [p.url, p.jobCount ?? 0]))
  if ((counts.get(best.url) ?? 0) < 3) return null

  const single: Recipe = { method: 'html', url: best.url }
  const singleJobs = (await prove(single)) ?? 0
  const extras = others.filter((p) => (counts.get(p.url) ?? 0) >= 3).slice(0, 4).map((p) => p.url)
  if (extras.length) {
    const multi: Recipe = { method: 'html', url: best.url, config: { listingUrls: extras } }
    const multiJobs = (await prove(multi)) ?? 0
    if (multiJobs > singleJobs) return { recipe: multi, jobs: multiJobs }
  }
  return singleJobs >= 3 ? { recipe: single, jobs: singleJobs } : null
}

/**
 * Works out how to scrape a company. Cheapest and most trustworthy signals first; every candidate
 * is proven by actually running it. Never throws: an undetectable company returns detection=null.
 *
 * Careers discovery (`discoverCareersSurface`, then `expandWithSitemap` when needed) finds the
 * pages; what it learns rides along in the recipe (listing URLs, sitemap locations, job path) so the
 * scraper starts exactly where detection finished.
 */
async function detectSourceBasic(input: DetectInput, options: DetectOptions = {}): Promise<DetectReport> {
  const attempts: string[] = []
  const surface = await discoverCareersSurface(input)
  attempts.push(...surface.notes)

  const pages: { url: string; html: string }[] = []
  const syncPages = () => {
    pages.length = 0
    if (surface.home) pages.push({ url: surface.home.url, html: surface.home.body })
    for (const p of surface.fetched) if (!pages.some((x) => x.url === p.url)) pages.push({ url: p.url, html: p.body })
  }
  syncPages()
  // Set when a page's postings name other employers. Whatever else detection finds on such a site is the board's listings too.
  let jobBoard: string | null = null
  const finish = (detection: Detection | null): DetectReport => ({
    detection: jobBoard ? null : detection,
    attempts,
    pages,
    discoveredPages: surface.pages,
    ...(jobBoard ? { notEmployer: jobBoard } : {}),
  })

  const currentCareersUrl = () =>
    surface.fetched.find((p) => listingScore(p.url) > 0)?.url ?? surface.fetched.find((p) => CAREERS_LINK.test(p.url))?.url ?? surface.fetched[0]?.url ?? null
  let careersUrl = currentCareersUrl()

  /** Evidence on the company's own pages: a linked ATS, JSON-LD postings, or a job list in the HTML. */
  const fromOwnPages = async (candidatePages: typeof surface.fetched, linkedAts: Detection | null, allowHtml = true): Promise<Detection | null> => {
    if (linkedAts?.jobsFound) return { ...linkedAts, careersUrl }

    for (const page of candidatePages) {
      const jobs = validateJobs(extractJsonLdJobs(page.body, page.url)).valid.length
      if (jobs > 0) {
        const employers = employerEvidence(jsonLdEmployerNames(page.body), input)
        if (employers === 'board') {
          jobBoard = `${page.url}: ${jobs} postings that name many other employers`
          attempts.push(`jsonld on ${page.url} → ${jobs}, but the postings name other employers: a job board`)
          return null
        }
        // The page is on the company's own site and its postings name the company, so there is no board of someone else's to rule out.
        const confirmed = employers === 'own' && rootDomain(page.url) === rootDomain(input.domain)
        attempts.push(`jsonld on ${page.url} → ${jobs}${confirmed ? ' (names this company as the employer)' : ''}`)
        return {
          recipe: { method: 'jsonld', url: page.url },
          confidence: confirmed ? JSONLD_OWN_CONFIDENCE : JSONLD_CONFIDENCE,
          jobsFound: jobs,
          careersUrl: page.url,
          evidence: confirmed ? 'JobPosting JSON-LD naming this company as the employer' : 'JobPosting JSON-LD',
        }
      }
    }

    const html = allowHtml ? await htmlRecipeFor(surface) : null
    if (html) {
      attempts.push(`html on ${html.recipe.url}${html.recipe.config ? ` + ${(html.recipe.config.listingUrls as string[]).length} more` : ''} → ${html.jobs}`)
      return { recipe: html.recipe, confidence: 0.65, jobsFound: html.jobs, careersUrl: html.recipe.url ?? null, evidence: 'Job links in page HTML' }
    }
    return null
  }

  // 1. ATS linked from (or redirected to from) the company's own pages.
  const fromSite = await bestFingerprint(findAtsFingerprints(pages.map((p) => `${p.url}\n${p.html}`).join('\n')), attempts, input)
  if (fromSite?.jobsFound) return finish({ ...fromSite, careersUrl })

  // 2. A recipe a discovery source suggested (an ATS board listed next to the company's name).
  if (input.hint) {
    const found = await proveJobs(input.hint)
    const jobs = found?.length ?? null
    attempts.push(`hint ${input.hint.method}:${input.hint.atsSlug ?? input.hint.url} → ${jobs ?? 'failed'}`)
    if (jobs) {
      // YC's own page says which website belongs to the company. When that is this company, nothing is left to guess.
      const owner = input.hint.method === 'yc' ? await confirmBoardOwner(input.hint, input, found ?? []) : null
      if (owner) {
        attempts.push(`hint yc:${input.hint.atsSlug} confirmed: ${owner}`)
        return finish({ recipe: input.hint, confidence: 0.9, jobsFound: jobs, careersUrl, evidence: `Y Combinator job page, confirmed: ${owner}` })
      }
      return finish({ recipe: input.hint, confidence: 0.85, jobsFound: jobs, careersUrl, evidence: 'ATS board from a job listing source' })
    }
  }

  /** Reads the sitemaps once and folds any careers pages they reveal into the surface. Returns the newly fetched pages. */
  let expanded = false
  let addedPages: typeof surface.fetched = []
  const expand = async () => {
    if (expanded) return addedPages
    expanded = true
    const notesBefore = surface.notes.length
    const fetchedBefore = surface.fetched.length
    await expandWithSitemap(surface)
    attempts.push(...surface.notes.slice(notesBefore))
    syncPages()
    careersUrl = currentCareersUrl()
    addedPages = surface.fetched.slice(fetchedBefore)
    return addedPages
  }
  const sitemapJobUrls = () => (surface.sitemap?.jobUrls ?? []).filter((u) => !surface.jobPathHint || new URL(u).pathname.includes(surface.jobPathHint))

  // 3. Structured data or a job list on the pages found so far.
  let htmlFallback: Detection | null = null
  const own = await fromOwnPages(surface.fetched, fromSite)
  if (jobBoard) return finish(null)
  if (own) {
    // A small HTML list is often just page one. If the sitemap shows far more jobs, keep looking.
    if (own.recipe.method === 'html' && own.jobsFound < PARTIAL_LISTING_JOBS) {
      await expand()
      const inSitemap = sitemapJobUrls().length
      if (inSitemap >= Math.max(MIN_SITEMAP_ADVANTAGE, own.jobsFound * 3)) {
        attempts.push(`html list (${own.jobsFound}) looks partial; sitemap has ${inSitemap} job urls`)
        htmlFallback = own
      }
    }
    if (!htmlFallback) return finish(own)
  }

  // 4. Sitemaps: careers pages the homepage never linked to, and the job-detail section.
  const added = await expand()
  if (added.length) {
    const linked = await bestFingerprint(findAtsFingerprints(added.map((p) => `${p.url}\n${p.body}`).join('\n')), attempts, input)
    const found = await fromOwnPages(added, linked?.jobsFound ? linked : fromSite, !htmlFallback)
    if (jobBoard) return finish(null)
    if (found) return finish(found)
  }

  // 4b. Job pages on the company's own site usually link out to the ATS that takes the application.
  const samples = sitemapJobUrls().slice(0, SAMPLE_JOB_PAGES)
  if (samples.length) {
    const fetchedSamples = await mapLimit(samples, 3, (url) => tryFetch(url, { retries: 0, timeoutMs: 12_000 }))
    const text = fetchedSamples.flatMap((r) => (r.status === 'fulfilled' && r.value ? [`${r.value.url}\n${r.value.body}`] : [])).join('\n')
    const fromJobPages = await bestFingerprint(findAtsFingerprints(text), attempts, input)
    if (fromJobPages?.jobsFound) return finish({ ...fromJobPages, careersUrl, evidence: `Linked from job page: ${fromJobPages.evidence.replace('Linked from site: ', '')}` })
  }

  // 5. Guessed ATS slugs. Only trusted for auto-approval when the board name matches the company.
  if (options.allowSlugProbe !== false && !fromSite) {
    const slugs = slugCandidates(input.name, input.domain)
    for (const method of SLUG_PROBE_METHODS) {
      const results = await mapLimit(slugs, 3, async (slug) => {
        const recipe: Recipe = { method, atsSlug: slug }
        return { recipe, found: await proveJobs(recipe) }
      })
      const hit = results.find((r) => r.status === 'fulfilled' && r.value.found?.length)
      if (!hit || hit.status !== 'fulfilled') continue
      const { recipe, found } = hit.value
      const jobs = found?.length ?? 0
      // A board that links to this company's own site, or whose postings name it, is this company's board. That is
      // as good as finding it linked from the site, so it can be approved without a person.
      const owner = await confirmBoardOwner(recipe, input, found ?? [])
      if (owner) {
        attempts.push(`probe ${recipe.method}:${recipe.atsSlug} → ${jobs} (confirmed: ${owner})`)
        return finish({ recipe, confidence: 0.9, jobsFound: jobs, careersUrl, evidence: `Guessed slug "${recipe.atsSlug}", confirmed: ${owner}` })
      }
      // Links and text didn't settle it. Read the company's own homepage next to a few postings and let a model say
      // whether they are the same organisation; "unsure" or any failure leaves the guess for a person.
      if (options.allowLlm && aiConfigured() && found?.length) {
        const check = await checkBoardBelongs({ name: input.name, domain: input.domain }, surface.home?.body, found)
        attempts.push(`probe ${recipe.method}:${recipe.atsSlug} → ${jobs} (read the postings: ${check.verdict})`)
        if (check.verdict === 'same') {
          return finish({ recipe, confidence: 0.9, jobsFound: jobs, careersUrl, evidence: `Guessed slug "${recipe.atsSlug}", confirmed by reading its postings: ${check.reason}` })
        }
      }
      const verified = recipe.method === 'greenhouse' && nameMatches(await greenhouseBoardName(recipe.atsSlug!), input.name)
      attempts.push(`probe ${recipe.method}:${recipe.atsSlug} → ${jobs}${verified ? ' (name match)' : ''}`)
      return finish({ recipe, confidence: verified ? 0.7 : 0.5, jobsFound: jobs, careersUrl, evidence: `Guessed slug "${recipe.atsSlug}"` })
    }
  }

  // 6. Job detail pages listed in the sitemap.
  const sitemap = surface.sitemap
  const jobUrls = sitemapJobUrls()
  if (sitemap && jobUrls.length >= 3) {
    const config: Record<string, unknown> = {}
    if (sitemap.entryPoints.length) config.sitemapUrls = sitemap.entryPoints
    if (surface.jobPathHint) config.pathHint = surface.jobPathHint
    const recipe: Recipe = { method: 'sitemap', url: jobUrls[0] ? new URL(jobUrls[0]).origin : surface.origin, config }
    const jobs = await prove(recipe)
    attempts.push(`sitemap ${jobUrls.length} urls → ${jobs ?? 'failed'}`)
    if (jobs) return finish({ recipe, confidence: 0.55, jobsFound: jobs, careersUrl, evidence: 'Job URLs in sitemap' })
  }
  if (htmlFallback) return finish(htmlFallback)

  // 6b. A homepage plain HTTP could not open (a bot wall, a site that needs scripts to show anything) often opens in the
  // browser. Without it a large employer behind a bot wall is rejected as "site unreachable" with nothing looked at.
  let renderTarget = careersUrl ?? input.careersUrl
  if (options.allowBrowser && !surface.home && !renderTarget) {
    try {
      const home = await renderPage(input.website || `https://${input.domain}`)
      pages.unshift({ url: home.finalUrl, html: home.html })
      attempts.push(`browser homepage ${home.status ?? 'loaded'} ${home.finalUrl}`)
      const linked = await bestFingerprint(findAtsFingerprints([home.finalUrl, ...home.frameUrls, home.html].join('\n')), attempts, input)
      if (linked?.jobsFound) return finish({ ...linked, careersUrl: null })
      const link = extractLinks(home.html, home.finalUrl).find((l) => CAREERS_LINK.test(l.url) || CAREERS_LINK.test(l.text))
      if (link) {
        careersUrl = link.url
        renderTarget = link.url
        attempts.push(`browser homepage links to ${link.url}`)
      }
    } catch (err) {
      attempts.push(`browser homepage failed: ${(err as Error).message.slice(0, 200)}`)
    }
  }

  // 7. JavaScript-rendered careers page.
  if (options.allowBrowser && renderTarget) {
    try {
      const page = await renderPage(renderTarget)
      pages.push({ url: page.finalUrl, html: page.html })

      const rendered = await bestFingerprint(findAtsFingerprints([page.finalUrl, ...page.frameUrls, page.html].join('\n')), attempts, input)
      if (rendered?.jobsFound) return finish({ ...rendered, careersUrl: renderTarget })

      const jsonLd = validateJobs(extractJsonLdJobs(page.html, page.finalUrl)).valid.length
      const html = validateJobs(extractHtmlJobs(page.html, page.finalUrl)).valid.length
      attempts.push(`browser render → jsonld ${jsonLd}, html ${html}`)
      if (jsonLd > 0 || html >= 3) {
        return finish({
          recipe: { method: 'browser', url: page.finalUrl },
          confidence: 0.6,
          jobsFound: Math.max(jsonLd, html),
          careersUrl: page.finalUrl,
          evidence: 'Jobs visible after rendering',
        })
      }

      // 8. Last resort: read the rendered page with a model.
      if (options.allowLlm && aiConfigured()) {
        const jobs = validateJobs(await extractJobsWithLlm(page.html, page.finalUrl)).valid.length
        attempts.push(`llm → ${jobs}`)
        if (jobs > 0) {
          return finish({ recipe: { method: 'llm', url: page.finalUrl }, confidence: 0.4, jobsFound: jobs, careersUrl: page.finalUrl, evidence: 'LLM read the careers page' })
        }
      }
    } catch (err) {
      attempts.push(`browser failed: ${(err as Error).message.slice(0, 200)}`)
    }
  }

  // An ATS board linked from the site with no openings right now is still the right recipe.
  if (fromSite) return finish({ ...fromSite, careersUrl })
  return finish(null)
}

/** A rules recipe on the company's own domain, with real postings on the sampled pages, is as trustworthy as a linked ATS. */
const AGENT_OWN_SITE_CONFIDENCE = 0.9
const AGENT_UNVERIFIED_CONFIDENCE = 0.7
const AGENT_LLM_CONFIDENCE = 0.4

/**
 * Runs the rule-based detection, then lets the AI agent try when the rules found nothing or only a weak
 * guess (an HTML/sitemap/browser/LLM recipe). The agent's answer replaces the guess only when it reads
 * at least as many jobs; an ATS board that returns jobs always wins.
 */
export async function detectSource(input: DetectInput, options: DetectOptions = {}): Promise<DetectReport> {
  const report = await detectSourceBasic(input, options)
  // A job board has no job list of its own for the agent to find.
  if (report.notEmployer || !options.allowAgent || !aiConfigured()) return report
  const current = report.detection
  if (current && (isAtsMethod(current.recipe.method) || current.confidence >= AGENT_OWN_SITE_CONFIDENCE)) return report

  const startUrl = report.detection?.careersUrl ?? input.careersUrl ?? report.discoveredPages.find((p) => p.kind === 'careers_home' || p.kind === 'job_listing')?.url ?? input.website ?? `https://${input.domain}`
  try {
    const out = await discoverJobsWithAgent({ name: input.name, domain: input.domain, startUrl, allowBrowser: options.allowBrowser })
    report.attempts.push(`agent ${out.status}: ${out.reason} ($${out.usage.costUsd.toFixed(4)})`, ...out.trail.map((t) => `  agent ${t.kind} ${t.url}: ${t.detail}`))
    if (!out.recipe || out.status === 'none') return report

    if (out.status === 'ats' && !out.atsJobs) {
      // Linked from the company's own site but unreadable from here. It still beats a weak guess (a partial sitemap list), which
      // would never reach every job; but a trusted recipe or one that already reads jobs stays.
      if (current && (current.confidence >= AGENT_UNVERIFIED_CONFIDENCE && current.jobsFound > 0 && isAtsMethod(current.recipe.method))) return report
      return { ...report, detection: { recipe: out.recipe, confidence: 0.75, jobsFound: 0, careersUrl: out.listingUrl ?? startUrl, evidence: `${UNREADABLE_BOARD_EVIDENCE}: ${out.ats?.url ?? ''}` } }
    }
    if (out.status === 'ats') {
      return { ...report, detection: { recipe: out.recipe, confidence: 0.9, jobsFound: out.atsJobs ?? 0, careersUrl: out.listingUrl ?? startUrl, evidence: `ATS board found by AI-guided browsing: ${out.ats?.url ?? ''}` } }
    }
    const jobsFound = out.recipeCheck && out.recipeKind === 'rules' ? out.recipeCheck.jobs : out.jobs.length
    if (current && jobsFound < current.jobsFound) return report
    const realSamples = out.samples.filter((s) => s.isJobPosting).length
    const ownSite = !!out.listingUrl && !!rootDomain(out.listingUrl) && rootDomain(out.listingUrl) === rootDomain(input.domain)
    // JobPosting data on the list page is structured proof of a real job list, even when the job pages themselves can't be fetched.
    // A one- or two-job list can't offer two sampled postings; having every one of its jobs read as a posting is the same proof.
    const verified = (realSamples > 0 && realSamples >= Math.min(2, out.jobs.length)) || out.extractedBy === 'jsonld'
    const trusted = out.recipeKind === 'rules' && ownSite && verified && out.sampleNoise === 0
    const confidence = out.recipeKind === 'llm' ? AGENT_LLM_CONFIDENCE : trusted ? AGENT_OWN_SITE_CONFIDENCE : AGENT_UNVERIFIED_CONFIDENCE
    // Never trade a better-trusted recipe for a weaker one.
    if (current && confidence < current.confidence) return report
    return {
      ...report,
      detection: {
        recipe: out.recipe,
        confidence,
        jobsFound,
        careersUrl: out.listingUrl,
        evidence: `AI-guided: ${out.jobs.length} jobs on ${out.listingUrl}, ${realSamples}/${out.samples.length} sampled links are postings${out.recipeKind === 'llm' ? ', no rule recipe fits' : ''}`,
        region: out.region,
      },
    }
  } catch (err) {
    report.attempts.push(`agent failed: ${(err as Error).message.slice(0, 200)}`)
    return report
  }
}

/** Saves a detection as the company's recipe. A changed recipe gets a fresh start and an immediate scrape. */
export async function saveDetection(
  db: ServiceClient,
  companyId: string,
  detection: Detection,
  pages: DiscoveredPage[] = [],
): Promise<{ changed: boolean }> {
  const { data: current } = await db
    .from('company_sources')
    .select('method, ats_slug, url, config')
    .eq('company_id', companyId)
    .maybeSingle()
  const next = {
    method: detection.recipe.method,
    ats_slug: detection.recipe.atsSlug ?? null,
    url: detection.recipe.url ?? null,
    config: (detection.recipe.config ?? {}) as never,
  }
  const changed =
    !current ||
    current.method !== next.method ||
    current.ats_slug !== next.ats_slug ||
    current.url !== next.url ||
    JSON.stringify(withoutListState((current.config ?? {}) as Record<string, unknown>)) !== JSON.stringify(next.config)

  const { error } = await db.from('company_sources').upsert(
    {
      company_id: companyId,
      ...next,
      confidence: detection.confidence,
      detected_at: new Date().toISOString(),
      ...(changed ? { failures: 0 } : {}),
    },
    { onConflict: 'company_id' },
  )
  if (error) throw error

  const companyUpdate: Update<'companies'> = {}
  if (detection.careersUrl) companyUpdate.careers_url = detection.careersUrl
  if (changed) {
    companyUpdate.health = 'degraded'
    companyUpdate.consecutive_failures = 0
    companyUpdate.next_scrape_at = new Date().toISOString()
  }
  if (Object.keys(companyUpdate).length) {
    const { error: updateError } = await db.from('companies').update(companyUpdate).eq('id', companyId)
    if (updateError) throw updateError
  }
  await saveDiscoveredPages(db, companyId, pages)
  return { changed }
}

/** Postgres / PostgREST codes for "table does not exist", so detection still works before the migration is applied. */
const MISSING_TABLE = new Set(['42P01', 'PGRST205'])

/** Replaces the company's stored careers pages with what the latest detection found. */
export async function saveDiscoveredPages(db: ServiceClient, companyId: string, pages: DiscoveredPage[]): Promise<void> {
  if (!pages.length) return
  const seen = new Set<string>()
  const rows = pages
    .filter((p) => !seen.has(p.url) && seen.add(p.url))
    .slice(0, 25)
    .map((p) => ({ company_id: companyId, url: p.url.slice(0, 2048), kind: p.kind, source: p.source, job_count: p.jobCount, last_seen_at: new Date().toISOString() }))
  const removed = await db.from('company_pages').delete().eq('company_id', companyId)
  if (removed.error) {
    if (MISSING_TABLE.has(removed.error.code)) return
    throw removed.error
  }
  const { error } = await db.from('company_pages').insert(rows)
  if (error) throw error
}
