import * as cheerio from 'cheerio'
import { asArray, asRecord, countryCode, joinNonEmpty, str, workplaceFrom } from '../ats/shared'
import { absoluteUrl, cleanText, htmlToText, toIsoDate, toInt } from '../text'
import { emptyJob, type RawJob } from '../types'

function collectNodes(value: unknown, out: Record<string, unknown>[]) {
  if (Array.isArray(value)) {
    value.forEach((v) => collectNodes(v, out))
    return
  }
  const node = asRecord(value)
  if (!Object.keys(node).length) return
  out.push(node)
  collectNodes(node['@graph'], out)
  collectNodes(node.itemListElement, out)
  collectNodes(node.item, out)
}

function isJobPosting(node: Record<string, unknown>): boolean {
  const type = node['@type']
  return Array.isArray(type) ? type.includes('JobPosting') : type === 'JobPosting'
}

function jobLocation(node: Record<string, unknown>) {
  const places = asArray(node.jobLocation).length ? asArray(node.jobLocation) : [node.jobLocation]
  const texts: string[] = []
  const codes: string[] = []
  for (const p of places) {
    const address = asRecord(asRecord(p).address)
    const text = joinNonEmpty([address.addressLocality, address.addressRegion, address.addressCountry], ', ')
    if (text) texts.push(text)
    const country = asRecord(address.addressCountry).name ?? address.addressCountry
    const code = countryCode(country)
    if (code) codes.push(code)
  }
  for (const req of asArray(node.applicantLocationRequirements)) {
    const code = countryCode(asRecord(req).name)
    if (code) codes.push(code)
  }
  return { location: texts.length ? [...new Set(texts)].join('; ') : null, codes: [...new Set(codes)] }
}

export function jobPostingToRaw(node: Record<string, unknown>, pageUrl: string): RawJob {
  const { location, codes } = jobLocation(node)
  const salary = asRecord(asRecord(node.baseSalary).value)
  const yearly = String(salary.unitText ?? asRecord(node.baseSalary).unitText ?? '').toUpperCase() === 'YEAR'
  const identifier = asRecord(node.identifier)
  const url = str(node.url) ? absoluteUrl(String(node.url), pageUrl) : pageUrl
  return emptyJob({
    externalId: str(identifier.value) ?? str(node.identifier),
    url,
    title: cleanText(node.title, 300),
    description: htmlToText(str(node.description)),
    department: cleanText(asRecord(node.hiringOrganization).department ?? node.occupationalCategory),
    location,
    workplace: node.jobLocationType === 'TELECOMMUTE' ? 'remote' : workplaceFrom(null),
    employmentType: Array.isArray(node.employmentType) ? String(node.employmentType[0]) : str(node.employmentType),
    postedAt: toIsoDate(node.datePosted),
    salaryMin: yearly ? toInt(salary.minValue ?? salary.value) : null,
    salaryMax: yearly ? toInt(salary.maxValue ?? salary.value) : null,
    salaryCurrency: str(asRecord(node.baseSalary).currency),
    countryCodes: codes,
  })
}

function jobPostingNodes(html: string): Record<string, unknown>[] {
  const $ = cheerio.load(html)
  const nodes: Record<string, unknown>[] = []
  $('script[type="application/ld+json"]').each((_, el) => {
    const text = $(el).contents().text().trim()
    if (!text) return
    try {
      collectNodes(JSON.parse(text), nodes)
    } catch {
      // Malformed JSON-LD is common; skip the block rather than failing the page.
    }
  })
  return nodes.filter(isJobPosting)
}

/** Extracts all JobPosting entries from JSON-LD blocks in an HTML page. */
export function extractJsonLdJobs(html: string, pageUrl: string): RawJob[] {
  return jobPostingNodes(html).map((n) => jobPostingToRaw(n, pageUrl))
}

/** The employer each JobPosting on the page names (`hiringOrganization`), one entry per posting; empty when it names none. */
export function jsonLdEmployerNames(html: string): string[] {
  return jobPostingNodes(html).flatMap((n) => {
    const org = Array.isArray(n.hiringOrganization) ? n.hiringOrganization[0] : n.hiringOrganization
    const name = typeof org === 'string' ? org : asRecord(org).name
    const cleaned = cleanText(name, 200)
    return cleaned ? [cleaned] : []
  })
}

export type EmployerEvidence = 'own' | 'board' | 'unknown'

const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/**
 * Whose postings are these? `own` when most of them name the company the site belongs to, `board` when many different
 * employers are named and almost none is this company (a job board or aggregator, whose postings aren't the site's own),
 * `unknown` otherwise: no names given, a few of them, or brand names that differ from the site's. Only a clear picture
 * either way is acted on; a brand family with a handful of names stays unknown rather than being called a board.
 */
export function employerEvidence(names: readonly string[], company: { name: string; domain: string }): EmployerEvidence {
  if (!names.length) return 'unknown'
  const label = (company.domain.toLowerCase().replace(/^www\./, '').split('.')[0] ?? '').replace(/[^\p{L}\p{N}]/gu, '')
  const own = [letters(company.name), label].filter((t) => t.length >= 3)
  const matches = (name: string) => {
    const n = letters(name)
    return n.length >= 3 && own.some((o) => n.includes(o) || o.includes(n))
  }
  const share = names.filter(matches).length / names.length
  if (share >= 0.5) return 'own'
  const distinct = new Set(names.map(letters)).size
  return names.length >= 6 && distinct >= 5 && share < 0.3 ? 'board' : 'unknown'
}
