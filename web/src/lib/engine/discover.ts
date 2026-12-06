import { aiOutageSince, AiUnavailableError } from '@/lib/ai/telemetry'
import * as cheerio from 'cheerio'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import type { ServiceClient } from '@/lib/supabase/service'
import { chunk, selectAll } from '@/lib/db/paginate'
import { detectSource, saveDetection, saveDiscoveredPages, UNREADABLE_BOARD_EVIDENCE, UNREADABLE_BOARD_REASON } from './detect'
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
import { siteName } from './site-name'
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

/** The page's own one-line description of the company. */
export function siteDescription(html: string): string | null {
  const $ = cheerio.load(html)
  return cleanText($('meta[name="description"]').attr('content') ?? $('meta[property="og:description"]').attr('content'), 400)
}

export function nameFromDomain(domain: string): string {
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
 * Decides what to do with a candidate company. Clear wins are activated, clear misses rejected,
 * and anything uncertain left as a candidate with a reason for a human to review.
 */
export async function evaluateCandidate(
  db: ServiceClient,
  companyId: string,
  options: { allowBrowser?: boolean; allowLlm?: boolean; /** Let the AI-guided agent find job pages the rules can't (see `detectSource`). */ allowAgent?: boolean; /** Let a model settle the industry when the rules are unsure. Default on when a key is configured. */ allowIndustryLlm?: boolean } = {},
): Promise<Evaluation> {
  const { data: company, error } = await db.from('companies').select('id, name, domain, website, careers_url, region, hq_country, country, discovery_hint, industry, logo_url').eq('id', companyId).single()
  if (error) throw error

  const startedAt = Date.now()
  const report = await detectSource(
    { name: company.name, domain: company.domain, website: company.website, careersUrl: company.careers_url, hint: company.discovery_hint as Recipe | null },
    { allowBrowser: !!options.allowBrowser, allowLlm: !!options.allowLlm, allowAgent: !!options.allowAgent, allowSlugProbe: true },
  )
  // An out-of-credit model makes the agent and the model read fail quietly, and the rest of detection then reports
  // "no readable job source". That is not a verdict about the company: leave it unevaluated for when the model is back.
  if (aiOutageSince(startedAt)) throw new AiUnavailableError()
  const home = report.pages[0]
  const name = home && company.name === nameFromDomain(company.domain) ? siteName(home.html, company.domain, company.name) : company.name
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
    evaluation = report.notEmployer
      ? { status: 'rejected', reason: `Job board or aggregator: its postings name other employers (${report.notEmployer})`.slice(0, 300) }
      : !home
      ? { status: 'rejected', reason: 'Site unreachable' }
      : careersPage
        ? { status: 'candidate', reason: `${diagnoseNoSource(report.pages) ?? 'No readable job source (it may need a different approach)'} - ${careersPage.url}` }
        : { status: 'rejected', reason: 'No job source found on the site' }
    await saveDiscoveredPages(db, companyId, report.discoveredPages)
  } else {
    // A board that was readable a moment ago and now errors (a rate limit, a block) is not an empty board.
    let extractError: string | null = null
    const result = await runExtractor(report.detection.recipe, { sample: true }).catch((err) => {
      extractError = String((err as Error)?.message ?? err).slice(0, 120)
      return null
    })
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
      evaluation = extractError
        ? { status: 'candidate', reason: `${UNREADABLE_BOARD_REASON}: ${extractError}`.slice(0, 300) }
        : linkedButUnreadable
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

export type DiscoveredFrom = 'outbound_link' | 'yc' | 'a16z' | 'ats_probe' | 'manual' | 'hn_hiring' | 'simplify' | 'remote_in_tech' | 'industry_seeds' | 'wikidata' | 'common_crawl' | 'user_submission' | 'wantedly' | 'wayback' | 'workable_search' | 'web_search' | 'sec' | 'jobposting'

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
  /** Listed on a stock exchange: a large employer. Marked on companies we already track too (see `markListed`). */
  listed?: boolean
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
          listed: !!r.listed,
        })),
        { onConflict: 'domain', ignoreDuplicates: true },
      )
      .select('id')
    if (error) throw error
    added += data?.length ?? 0
  }
  return added
}

/**
 * Marks companies as listed on a stock exchange, including ones we have tracked for a while: `addCandidates` leaves a
 * known domain untouched, but a company's size is as true of the company we found last month as of a new one.
 */
export async function markListed(db: ServiceClient, domains: string[]): Promise<number> {
  let marked = 0
  for (const part of chunk([...new Set(domains)], 150)) {
    const { data, error } = await db.from('companies').update({ listed: true }).in('domain', part).eq('listed', false).select('id')
    if (error) throw error
    marked += data?.length ?? 0
  }
  return marked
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
