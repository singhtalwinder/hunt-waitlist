import { aiConfigured } from '@/lib/ai/models'
import type { Update } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { findAtsFingerprints, type AtsFingerprint } from './ats/fingerprint'
import { greenhouseBoardName } from './ats/greenhouse'
import { renderPage } from './browser'
import { runExtractor } from './extract'
import { extractHtmlJobs, extractLinks } from './extract/html'
import { extractJsonLdJobs } from './extract/jsonld'
import { extractJobsWithLlm } from './extract/llm'
import { findSitemapJobUrls } from './extract/sitemap'
import { fetchHtml, mapLimit, type FetchResponse } from './http'
import { rootDomain } from './text'
import type { AtsMethod, Recipe } from './types'
import { validateJobs } from './validate'

export interface DetectInput {
  name: string
  domain: string
  website?: string | null
  careersUrl?: string | null
}

export interface DetectOptions {
  /** Headless Chromium is only available on the browser machine. */
  allowBrowser?: boolean
  allowLlm?: boolean
  /** Guess ATS slugs from the company name when nothing is linked from the site. */
  allowSlugProbe?: boolean
}

export interface Detection {
  recipe: Recipe
  /** 0.9 linked from the company's own site and verified; 0.5 a guessed slug that happened to exist. */
  confidence: number
  jobsFound: number
  careersUrl: string | null
  evidence: string
}

export interface DetectReport {
  detection: Detection | null
  attempts: string[]
  /** Raw homepage/careers HTML, reused by discovery for outbound links. */
  pages: { url: string; html: string }[]
}

const CAREERS_LINK = /career|jobs|join[-_ ]?(us|the[-_ ]team)?|hiring|work[-_ ]?(with|for|at)[-_ ]?us|open[-_ ]?(positions|roles)|vacanc|opportunit/i
const CAREERS_PATHS = ['/careers', '/jobs', '/company/careers', '/about/careers', '/join-us', '/careers/jobs']
const PROBE_METHODS: AtsMethod[] = ['greenhouse', 'lever', 'ashby', 'workable', 'recruitee', 'smartrecruiters']

async function tryFetch(url: string): Promise<FetchResponse | null> {
  try {
    const res = await fetchHtml(url, { allowHttpErrors: true, retries: 1, timeoutMs: 15_000 })
    if (res.status >= 400 || !/html|xml|text/i.test(res.contentType || 'text/html')) return null
    return res
  } catch {
    return null
  }
}

/** Runs a candidate recipe for real; detection only ever returns recipes that just worked. */
async function prove(recipe: Recipe): Promise<number | null> {
  try {
    const result = await runExtractor(recipe)
    return validateJobs(result.jobs).valid.length
  } catch {
    return null
  }
}

function recipeFromFingerprint(fp: AtsFingerprint): Recipe {
  return fp.method === 'workday'
    ? { method: 'workday', atsSlug: fp.slug, url: fp.url, config: fp.config ?? {} }
    : { method: fp.method, atsSlug: fp.slug, config: fp.config ?? {} }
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

async function bestFingerprint(fingerprints: AtsFingerprint[], attempts: string[]): Promise<Detection | null> {
  let fallback: Detection | null = null
  for (const fp of fingerprints.slice(0, 6)) {
    const recipe = recipeFromFingerprint(fp)
    const jobs = await prove(recipe)
    attempts.push(`fingerprint ${fp.method}:${fp.slug} → ${jobs === null ? 'failed' : `${jobs} jobs`}`)
    if (jobs === null) continue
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

/**
 * Works out how to scrape a company. Cheapest and most trustworthy signals first; every candidate
 * is proven by actually running it. Never throws: an undetectable company returns detection=null.
 */
export async function detectSource(input: DetectInput, options: DetectOptions = {}): Promise<DetectReport> {
  const attempts: string[] = []
  const pages: { url: string; html: string }[] = []
  const origin = `https://${input.domain.replace(/^https?:\/\//, '').replace(/\/.*$/, '')}`

  const home = await tryFetch(input.website || origin)
  attempts.push(`homepage ${home ? home.status : 'unreachable'}`)
  if (home) pages.push({ url: home.url, html: home.body })

  const candidateUrls = new Set<string>()
  if (input.careersUrl) candidateUrls.add(input.careersUrl)
  if (home) {
    for (const link of extractLinks(home.body, home.url)) {
      if (CAREERS_LINK.test(link.url) || CAREERS_LINK.test(link.text)) candidateUrls.add(link.url)
      if (candidateUrls.size >= 6) break
    }
  }
  for (const path of CAREERS_PATHS) candidateUrls.add(`${home ? new URL(home.url).origin : origin}${path}`)

  const fetched = await mapLimit([...candidateUrls].slice(0, 10), 4, tryFetch)
  const careersPages: FetchResponse[] = []
  for (const r of fetched) {
    if (r.status === 'fulfilled' && r.value && !pages.some((p) => p.url === r.value!.url)) {
      careersPages.push(r.value)
      pages.push({ url: r.value.url, html: r.value.body })
    }
  }
  attempts.push(`careers pages ${careersPages.length}/${candidateUrls.size}`)

  // 1. ATS linked from (or redirected to from) the company's own pages.
  const text = pages.map((p) => `${p.url}\n${p.html}`).join('\n')
  const fingerprints = findAtsFingerprints(text)
  const fromSite = await bestFingerprint(fingerprints, attempts)
  const careersUrl = careersPages.find((p) => CAREERS_LINK.test(p.url))?.url ?? careersPages[0]?.url ?? null
  if (fromSite?.jobsFound) return { detection: { ...fromSite, careersUrl }, attempts, pages }

  // 2. Structured data on careers pages.
  for (const page of careersPages) {
    const jobs = validateJobs(extractJsonLdJobs(page.body, page.url)).valid.length
    if (jobs > 0) {
      attempts.push(`jsonld on ${page.url} → ${jobs}`)
      return {
        detection: { recipe: { method: 'jsonld', url: page.url }, confidence: 0.8, jobsFound: jobs, careersUrl: page.url, evidence: 'JobPosting JSON-LD' },
        attempts,
        pages,
      }
    }
  }

  // 3. Server-rendered listing.
  for (const page of careersPages) {
    const jobs = validateJobs(extractHtmlJobs(page.body, page.url)).valid.length
    if (jobs >= 3) {
      attempts.push(`html on ${page.url} → ${jobs}`)
      return {
        detection: { recipe: { method: 'html', url: page.url }, confidence: 0.65, jobsFound: jobs, careersUrl: page.url, evidence: 'Job links in page HTML' },
        attempts,
        pages,
      }
    }
  }

  // 4. Guessed ATS slugs. Only trusted for auto-approval when the board name matches the company.
  if (options.allowSlugProbe !== false && !fromSite) {
    const slugs = slugCandidates(input.name, input.domain)
    for (const method of PROBE_METHODS) {
      const results = await mapLimit(slugs, 3, async (slug) => {
        const recipe: Recipe = { method, atsSlug: slug }
        return { recipe, jobs: await prove(recipe) }
      })
      const hit = results.find((r) => r.status === 'fulfilled' && r.value.jobs)
      if (!hit || hit.status !== 'fulfilled') continue
      const { recipe, jobs } = hit.value
      const verified = recipe.method === 'greenhouse' && nameMatches(await greenhouseBoardName(recipe.atsSlug!), input.name)
      attempts.push(`probe ${recipe.method}:${recipe.atsSlug} → ${jobs}${verified ? ' (name match)' : ''}`)
      return {
        detection: { recipe, confidence: verified ? 0.7 : 0.5, jobsFound: jobs ?? 0, careersUrl, evidence: `Guessed slug "${recipe.atsSlug}"` },
        attempts,
        pages,
      }
    }
  }

  // 5. Sitemap job pages.
  const sitemapUrls = await findSitemapJobUrls(home ? new URL(home.url).origin : origin).catch(() => [])
  if (sitemapUrls.length >= 3) {
    const recipe: Recipe = { method: 'sitemap', url: home?.url ?? origin }
    const jobs = await prove(recipe)
    attempts.push(`sitemap ${sitemapUrls.length} urls → ${jobs ?? 'failed'}`)
    if (jobs) {
      return { detection: { recipe, confidence: 0.55, jobsFound: jobs, careersUrl, evidence: 'Job URLs in sitemap' }, attempts, pages }
    }
  }

  // 6. JavaScript-rendered careers page.
  const renderTarget = careersUrl ?? input.careersUrl
  if (options.allowBrowser && renderTarget) {
    try {
      const page = await renderPage(renderTarget)
      pages.push({ url: page.finalUrl, html: page.html })
      const rendered = await bestFingerprint(findAtsFingerprints([page.finalUrl, ...page.frameUrls, page.html].join('\n')), attempts)
      if (rendered?.jobsFound) return { detection: { ...rendered, careersUrl: renderTarget }, attempts, pages }

      const jsonLd = validateJobs(extractJsonLdJobs(page.html, page.finalUrl)).valid.length
      const html = validateJobs(extractHtmlJobs(page.html, page.finalUrl)).valid.length
      attempts.push(`browser render → jsonld ${jsonLd}, html ${html}`)
      if (jsonLd > 0 || html >= 3) {
        return {
          detection: {
            recipe: { method: 'browser', url: page.finalUrl },
            confidence: 0.6,
            jobsFound: Math.max(jsonLd, html),
            careersUrl: page.finalUrl,
            evidence: 'Jobs visible after rendering',
          },
          attempts,
          pages,
        }
      }

      // 7. Last resort: read the rendered page with a model.
      if (options.allowLlm && aiConfigured()) {
        const jobs = validateJobs(await extractJobsWithLlm(page.html, page.finalUrl)).valid.length
        attempts.push(`llm → ${jobs}`)
        if (jobs > 0) {
          return {
            detection: { recipe: { method: 'llm', url: page.finalUrl }, confidence: 0.4, jobsFound: jobs, careersUrl: page.finalUrl, evidence: 'LLM read the careers page' },
            attempts,
            pages,
          }
        }
      }
    } catch (err) {
      attempts.push(`browser failed: ${(err as Error).message.slice(0, 200)}`)
    }
  }

  // An ATS board linked from the site with no openings right now is still the right recipe.
  if (fromSite) return { detection: { ...fromSite, careersUrl }, attempts, pages }
  return { detection: null, attempts, pages }
}

/** Saves a detection as the company's recipe. A changed recipe gets a fresh start and an immediate scrape. */
export async function saveDetection(db: ServiceClient, companyId: string, detection: Detection): Promise<{ changed: boolean }> {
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
    JSON.stringify(current.config ?? {}) !== JSON.stringify(next.config)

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
  return { changed }
}
