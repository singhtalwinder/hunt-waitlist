import * as cheerio from 'cheerio'
import type { ServiceClient } from '@/lib/supabase/service'
import { detectSource, saveDetection } from './detect'
import { runExtractor } from './extract'
import { extractOutboundDomains } from './extract/html'
import { fetchHtml } from './http'
import { isInMarket, qualifyJobs } from './qualify'
import { cleanText } from './text'
import { validateJobs } from './validate'

/** Auto-approval needs an ATS linked from the company's own site and verified with live jobs. */
export const AUTO_APPROVE_CONFIDENCE = 0.9
export const AUTO_APPROVE_TECH_SHARE = 0.3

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

function nameFromDomain(domain: string): string {
  const label = domain.split('.')[0]
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Records the external companies a site links to and returns domains we don't know yet. */
export async function scanOutboundLinks(db: ServiceClient, company: { id: string; domain: string; website: string | null }): Promise<string[]> {
  let links: { domain: string; url: string }[] = []
  try {
    const page = await fetchHtml(company.website || `https://${company.domain}`, { retries: 1, timeoutMs: 15_000 })
    links = extractOutboundDomains(page.body, page.url).slice(0, 80)
  } catch {
    links = []
  }
  await db.from('companies').update({ links_scanned_at: new Date().toISOString() }).eq('id', company.id)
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
export async function evaluateCandidate(db: ServiceClient, companyId: string): Promise<Evaluation> {
  const { data: company, error } = await db.from('companies').select('id, name, domain, website, careers_url, region').eq('id', companyId).single()
  if (error) throw error

  const report = await detectSource(
    { name: company.name, domain: company.domain, website: company.website, careersUrl: company.careers_url },
    { allowBrowser: false, allowLlm: false, allowSlugProbe: true },
  )
  const home = report.pages[0]
  const name = home && company.name === nameFromDomain(company.domain) ? siteName(home.html, company.name) : company.name
  const now = new Date().toISOString()

  let evaluation: Evaluation
  let region = company.region
  let isTech: boolean | null = null
  if (!report.detection) {
    evaluation = home
      ? { status: 'rejected', reason: 'No job source found on the site' }
      : { status: 'rejected', reason: 'Site unreachable' }
  } else {
    const result = await runExtractor(report.detection.recipe).catch(() => null)
    const q = qualifyJobs(result ? validateJobs(result.jobs).valid : [])
    region = q.region === 'other' ? company.region : q.region
    isTech = q.techShare >= AUTO_APPROVE_TECH_SHARE
    await saveDetection(db, companyId, report.detection)

    if (q.jobs === 0) evaluation = { status: 'candidate', reason: 'Job source found but no open roles right now' }
    else if (!isInMarket(q)) evaluation = { status: 'rejected', reason: `No openings in the US, UK or EU (${q.jobs} roles elsewhere)` }
    else if (!isTech) evaluation = { status: 'candidate', reason: `Only ${Math.round(q.techShare * 100)}% of roles look technical` }
    else if (report.detection.confidence < AUTO_APPROVE_CONFIDENCE) {
      evaluation = { status: 'candidate', reason: `Source is a guess (${report.detection.evidence}); confirm it belongs to ${name}` }
    } else evaluation = { status: 'active', reason: `Auto-approved: ${report.detection.evidence}, ${q.inRegionJobs} roles in market` }
  }

  await db
    .from('companies')
    .update({
      name,
      status: evaluation.status,
      review_reason: evaluation.reason,
      evaluated_at: now,
      region,
      ...(isTech === null ? {} : { is_tech: isTech }),
      ...(evaluation.status === 'active' ? { next_scrape_at: now, health: 'healthy' } : {}),
    })
    .eq('id', companyId)
  return evaluation
}

/** Inserts newly seen domains as unevaluated candidates. */
export async function addCandidates(
  db: ServiceClient,
  rows: { domain: string; name?: string; website?: string; region?: 'us' | 'uk' | 'eu' | 'other' | 'unknown'; via?: string | null; from: 'outbound_link' | 'yc' | 'ats_probe' | 'manual' }[],
): Promise<number> {
  if (!rows.length) return 0
  const { data, error } = await db
    .from('companies')
    .upsert(
      rows.map((r) => ({
        domain: r.domain,
        name: r.name ?? nameFromDomain(r.domain),
        website: r.website ?? `https://${r.domain}`,
        region: r.region ?? 'unknown',
        status: 'candidate',
        discovered_from: r.from,
        discovered_via_company_id: r.via ?? null,
      })),
      { onConflict: 'domain', ignoreDuplicates: true },
    )
    .select('id')
  if (error) throw error
  return data?.length ?? 0
}
