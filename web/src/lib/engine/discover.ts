import { aiOutageSince, AiUnavailableError } from '@/lib/ai/telemetry'
import * as cheerio from 'cheerio'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import type { ServiceClient } from '@/lib/supabase/service'
import { chunk, selectAll } from '@/lib/db/paginate'
import { detectSource, saveDetection, saveDiscoveredPages, UNREADABLE_BOARD_EVIDENCE, UNREADABLE_BOARD_REASON } from './detect'
import { checkBoardBelongs } from './discovery/board-check'
import { findCareersByWebSearch, type SearchBudget } from './discovery/search'
import { sampleJobRegion } from './discovery/agent'
import { companyMarketRegion, parseLocation, type MarketRegion } from './location'
import { countryFromDomain } from './discovery/country'
import { boardKey } from './discovery/sources'
import { runExtractor } from './extract'
import { diagnoseNoSource } from './discovery/diagnose'
import { pickHubLinks } from './discovery/links'
import { extractLinks, extractOutboundDomains } from './extract/html'
import { fetchHtml, mapLimit } from './http'
import { classifyIndustry, isIndustry, type Industry } from './industry'
import { saveCompanyLogo } from './logo'
import { evaluationPlacement, qualifyJobs } from './qualify'
import { cleanText } from './text'
import type { Recipe } from './types'
import { validateJobs } from './validate'

/**
 * Auto-approval needs an ATS linked from the company's own site and verified with live jobs in our
 * markets. What the company does doesn't matter: Hunt matches every kind of job, so a hospital or a
 * bank is approved exactly like a software company.
 */
export const AUTO_APPROVE_CONFIDENCE = 0.9
/** Share of titles that look technical for the `is_tech` label. A label only; it never blocks approval. */
export const TECH_LABEL_SHARE = 0.3

export function siteName(html: string, fallback: string): string {
  const $ = cheerio.load(html)
  const candidates = [
    $('meta[property="og:site_name"]').attr('content'),
    $('meta[name="application-name"]').attr('content'),
    $('title').first().text().split(/\s[|–—·-]\s/)[0],
  ]
  for (const c of candidates) {
    const name = cleanText(c, 80)
    if (name && name.length >= 2) return name
  }
  return fallback
}

/** The page's own one-line description of the company. */
export function siteDescription(html: string): string | null {
  const $ = cheerio.load(html)
  return cleanText($('meta[name="description"]').attr('content') ?? $('meta[property="og:description"]').attr('content'), 400)
}

function nameFromDomain(domain: string): string {
  const label = domain.split('.')[0]
  return label.charAt(0).toUpperCase() + label.slice(1)
}

const LINKS_PER_PAGE = 80
const MAX_LINKS_PER_COMPANY = 200

/**
 * Records the external companies a tracked company links to and returns domains we don't know yet.
 * Reads the homepage plus the pages that list other companies (investors, customers, partners,
 * integrations); press and "about" pages are skipped because they mostly link media.
 */
export async function scanOutboundLinks(db: ServiceClient, company: { id: string; domain: string; website: string | null }): Promise<string[]> {
  const found = new Map<string, string>()
  try {
    const home = await fetchHtml(company.website || `https://${company.domain}`, { retries: 1, timeoutMs: 15_000 })
    for (const l of extractOutboundDomains(home.body, home.url).slice(0, LINKS_PER_PAGE)) found.set(l.domain, l.url)

    const hubs = pickHubLinks(extractLinks(home.body, home.url), home.url)
    const pages = await mapLimit(hubs, 3, (url) => fetchHtml(url, { retries: 0, timeoutMs: 12_000 }))
    for (const p of pages) {
      if (p.status !== 'fulfilled') continue
      for (const l of extractOutboundDomains(p.value.body, p.value.url).slice(0, LINKS_PER_PAGE)) if (!found.has(l.domain)) found.set(l.domain, p.value.url)
    }
  } catch {
    // An unreachable homepage still counts as scanned so we don't retry it every run.
  }
  await db.from('companies').update({ links_scanned_at: new Date().toISOString() }).eq('id', company.id)
  const links = [...found.entries()].slice(0, MAX_LINKS_PER_COMPANY).map(([domain, url]) => ({ domain, url }))
  if (!links.length) return []

  const domains = links.map((l) => l.domain)
  const { data: known } = await db.from('companies').select('id, domain').in('domain', domains)
  const idByDomain = new Map((known ?? []).map((k) => [k.domain, k.id]))
  await db.from('company_links').upsert(
    links.map((l) => ({ from_company_id: company.id, to_domain: l.domain, to_company_id: idByDomain.get(l.domain) ?? null, source_url: l.url })),
    { onConflict: 'from_company_id,to_domain', ignoreDuplicates: true },
  )
  return domains.filter((d) => !idByDomain.has(d))
}

export interface Evaluation {
  status: 'active' | 'candidate' | 'rejected'
  reason: string
}

/**
 * Searches the web for the company's careers page or job board, reads what is found with the normal detection, and keeps
 * the result only when a model reading the homepage next to the postings says they are the same organisation. A search
 * for a common name often lands on a different company's careers page.
 */
async function detectViaSearch(
  company: { name: string; domain: string; website: string | null; country: string | null; industry: string | null },
  homeHtml: string,
  detectOptions: { allowBrowser: boolean; allowLlm: boolean; allowAgent: boolean; allowSlugProbe: boolean },
): Promise<Awaited<ReturnType<typeof detectSource>> | null> {
  const found = await findCareersByWebSearch({ name: company.name, domain: company.domain, country: company.country })
  const url = found?.atsUrl ?? found?.careersUrl
  if (!url) return null
  const report = await detectSource({ name: company.name, domain: company.domain, website: company.website, careersUrl: url }, { ...detectOptions, allowSlugProbe: false })
  const detection = report.detection
  if (!detection) return null
  const jobs = await runExtractor(detection.recipe)
    .then((r) => validateJobs(r.jobs).valid)
    .catch(() => [])
  if (!jobs.length) return null
  const check = await checkBoardBelongs(
    { name: company.name, domain: company.domain, country: company.country, industry: company.industry },
    homeHtml,
    jobs.map((j) => ({ title: j.title, url: j.url, location: j.location, description: j.description })),
  )
  if (check.verdict !== 'same') return null
  return { ...report, detection: { ...detection, confidence: Math.max(detection.confidence, AUTO_APPROVE_CONFIDENCE), evidence: `Found by web search (${url}), confirmed by reading its postings: ${check.reason}` } }
}

/**
 * Decides what to do with a candidate company. Clear wins are activated, clear misses rejected,
 * and anything uncertain left as a candidate with a reason for a human to review.
 */
export async function evaluateCandidate(
  db: ServiceClient,
  companyId: string,
  options: { allowBrowser?: boolean; allowLlm?: boolean; /** Let the AI-guided agent find job pages the rules can't (see `detectSource`). */ allowAgent?: boolean; /** Let a model settle the industry when the rules are unsure. Default on when a key is configured. */ allowIndustryLlm?: boolean; /** Look the company up on the web when its own site gave nothing to follow. Each lookup takes one from the shared budget. */ search?: SearchBudget } = {},
): Promise<Evaluation> {
  const { data: company, error } = await db.from('companies').select('id, name, domain, website, careers_url, region, hq_country, country, discovery_hint, industry, logo_url, search_attempted_at').eq('id', companyId).single()
  if (error) throw error

  const startedAt = Date.now()
  const detectOptions = { allowBrowser: !!options.allowBrowser, allowLlm: !!options.allowLlm, allowAgent: !!options.allowAgent, allowSlugProbe: true }
  let report = await detectSource(
    { name: company.name, domain: company.domain, website: company.website, careersUrl: company.careers_url, hint: company.discovery_hint as Recipe | null },
    detectOptions,
  )
  // The site loaded but showed nothing to follow toward a careers page. A web search may know where the jobs are (an ATS
  // board, a group-wide jobs site). Once per company, within the run's budget, and only believed when the postings that
  // turn up read as this company's.
  const ownHome = report.pages[0]
  if (
    options.search &&
    options.search.left > 0 &&
    !report.detection &&
    ownHome &&
    !company.search_attempted_at &&
    !report.discoveredPages.some((p) => p.kind === 'careers_home' || p.kind === 'job_listing')
  ) {
    options.search.left -= 1
    await db.from('companies').update({ search_attempted_at: new Date().toISOString() }).eq('id', companyId)
    const viaSearch = await detectViaSearch(company, ownHome.html, detectOptions)
    if (viaSearch) report = { ...viaSearch, pages: report.pages }
  }
  // An out-of-credit model makes the agent and the model read fail quietly, and the rest of detection then reports
  // "no readable job source". That is not a verdict about the company: leave it unevaluated for when the model is back.
  if (aiOutageSince(startedAt)) throw new AiUnavailableError()
  const home = report.pages[0]
  const name = home && company.name === nameFromDomain(company.domain) ? siteName(home.html, company.name) : company.name
  const now = new Date().toISOString()

  let evaluation: Evaluation
  let region = company.region
  let isTech: boolean | null = null
  let industry: Industry | null = isIndustry(company.industry) ? company.industry : null
  const careersPage = report.discoveredPages.find((p) => p.kind === 'careers_home' || p.kind === 'job_listing')
  let careersUrl: string | null = null
  if (!report.detection) {
    // A real careers page we can't read over plain HTTP is probably JavaScript-rendered: worth a human
    // look (approving it runs browser detection) rather than a silent rejection.
    careersUrl = careersPage?.url ?? null
    evaluation = !home
      ? { status: 'rejected', reason: 'Site unreachable' }
      : careersPage
        ? { status: 'candidate', reason: `${diagnoseNoSource(report.pages) ?? 'No readable job source (it may need a different approach)'} - ${careersPage.url}` }
        : { status: 'rejected', reason: 'No job source found on the site' }
    await saveDiscoveredPages(db, companyId, report.discoveredPages)
  } else {
    const result = await runExtractor(report.detection.recipe).catch(() => null)
    const valid = result ? validateJobs(result.jobs).valid : []
    const q = qualifyJobs(valid)

    // Scraped lists (HTML, sitemap) often carry no location. Job text first, then sampled job pages, then the
    // company's own region (Wikidata HQ). Enrichment already fills empty job locations from that region.
    const known = valid.filter((j) => parseLocation(j.location, { countryCodes: j.countryCodes, workplace: j.workplace }).inRegion !== null).length
    const mostlyUnlocated = valid.length > 0 && known / valid.length < 0.5
    let sampledRegion: MarketRegion | null = null
    const companyRegion = companyMarketRegion(company)
    const early = evaluationPlacement(q, companyRegion)
    if (mostlyUnlocated && !early.placed) {
      sampledRegion = report.detection.region ?? (await sampleJobRegion(valid.map((j) => j.url), { useLlm: options.allowAgent }).catch(() => null))?.region ?? null
    }
    const place = evaluationPlacement(q, companyRegion, sampledRegion)
    region = place.region ?? company.region
    isTech = q.techShare >= TECH_LABEL_SHARE
    await saveDetection(db, companyId, report.detection, report.discoveredPages)

    if (!industry && valid.length) {
      const sample = valid.slice(0, 60)
      industry = await classifyIndustry(
        { name, domain: company.domain, description: home ? siteDescription(home.html) : null, titles: sample.map((j) => j.title), departments: sample.flatMap((j) => (j.department ? [j.department] : [])) },
        { useLlm: options.allowIndustryLlm },
      ).catch(() => null)
    }

    const placedHow =
      place.how === 'samples' ? `region ${place.region} from sampled job pages` : place.how === 'company' ? `region ${place.region} from the company` : `${q.inRegionJobs} roles with a known location`
    // The agent reports a board linked from the company's site that returned nothing as "blocked or empty". For a Workday
    // board of a large employer that is a block or a failure, never an empty board, so it must not be filed as "no open roles".
    const linkedButUnreadable = report.detection.jobsFound === 0 && report.detection.evidence.startsWith(UNREADABLE_BOARD_EVIDENCE)
    if (q.jobs === 0) {
      evaluation = linkedButUnreadable
        ? { status: 'candidate', reason: UNREADABLE_BOARD_REASON }
        : { status: 'candidate', reason: 'Job source found but no open roles right now' }
    }
    else if (!place.placed) evaluation = { status: 'rejected', reason: `None of the ${q.jobs} roles has a usable location` }
    else if (report.detection.confidence < AUTO_APPROVE_CONFIDENCE) {
      evaluation = { status: 'candidate', reason: `Source is a guess (${report.detection.evidence}); confirm it belongs to ${name}` }
    } else if (industry === 'staffing' || isRecruitmentFirm({ name, domain: company.domain })) {
      // Agencies post on behalf of other employers, so a "match" isn't a real opening at the company shown.
      evaluation = { status: 'candidate', reason: 'Recruitment or staffing agency: listings are for other employers' }
    } else evaluation = { status: 'active', reason: `Auto-approved: ${report.detection.evidence}, ${placedHow}` }
  }

  await db
    .from('companies')
    .update({
      name,
      ...(careersUrl ? { careers_url: careersUrl } : {}),
      status: evaluation.status,
      review_reason: evaluation.reason,
      evaluated_at: now,
      region,
      ...(industry && industry !== company.industry ? { industry } : {}),
      ...(isTech === null ? {} : { is_tech: isTech }),
      ...(evaluation.status === 'active' ? { next_scrape_at: now, health: 'healthy' } : {}),
    })
    .eq('id', companyId)
  if (evaluation.status === 'active' && !company.logo_url) {
    await saveCompanyLogo(db, { id: companyId, domain: company.domain, website: company.website, name }, { page: home ? { body: home.html, url: home.url } : undefined }).catch(() => null)
  }
  return evaluation
}

export type DiscoveredFrom = 'outbound_link' | 'yc' | 'a16z' | 'ats_probe' | 'manual' | 'hn_hiring' | 'simplify' | 'remote_in_tech' | 'industry_seeds' | 'wikidata' | 'common_crawl' | 'user_submission' | 'wantedly'

export interface CandidateInput {
  domain: string
  /** What the company does, when the source knows. Otherwise classified during evaluation. */
  industry?: Industry | null
  name?: string
  website?: string
  careersUrl?: string | null
  /** A recipe the source already knows; evaluation proves it before guessing. */
  hint?: Recipe | null
  region?: 'us' | 'uk' | 'eu' | 'other' | 'unknown'
  via?: string | null
  /** ISO country the source knows the company belongs to. Otherwise guessed from the domain's country code. */
  country?: string | null
  from: DiscoveredFrom
}

/** Inserts newly seen domains as unevaluated candidates. Domains we already track are left untouched. */
export async function addCandidates(db: ServiceClient, rows: CandidateInput[]): Promise<number> {
  if (!rows.length) return 0
  const unique = new Map(rows.map((r) => [r.domain, r]))
  let added = 0
  for (const part of chunk([...unique.values()], 200)) {
    const { data, error } = await db
      .from('companies')
      .upsert(
        part.map((r) => ({
          domain: r.domain,
          name: r.name ?? nameFromDomain(r.domain),
          website: r.website ?? `https://${r.domain}`,
          careers_url: r.careersUrl ?? null,
          discovery_hint: (r.hint ?? null) as never,
          industry: r.industry ?? null,
          region: r.region ?? 'unknown',
          status: 'candidate',
          discovered_from: r.from,
          discovered_via_company_id: r.via ?? null,
          country: r.country ?? countryFromDomain(r.domain),
          country_source: r.country ? 'source' : countryFromDomain(r.domain) ? 'tld' : null,
        })),
        { onConflict: 'domain', ignoreDuplicates: true },
      )
      .select('id')
    if (error) throw error
    added += data?.length ?? 0
  }
  return added
}

/** Keys (see `boardKey`) of every ATS board we already scrape, so discovery doesn't re-add them. */
export async function knownBoardKeys(db: ServiceClient): Promise<Set<string>> {
  const rows = await selectAll<{ method: string; ats_slug: string | null; config: unknown }>((from, to) =>
    db.from('company_sources').select('method, ats_slug, config').order('id').range(from, to),
  )
  const keys = new Set<string>()
  for (const r of rows) {
    try {
      keys.add(boardKey({ method: r.method as Recipe['method'], atsSlug: r.ats_slug, config: (r.config ?? {}) as Record<string, unknown> }))
    } catch {
      // Malformed config on a non-ATS row; it can't collide with a board.
    }
  }
  return keys
}
