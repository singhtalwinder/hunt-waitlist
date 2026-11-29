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

/** Extracts all JobPosting entries from JSON-LD blocks in an HTML page. */
export function extractJsonLdJobs(html: string, pageUrl: string): RawJob[] {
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
  return nodes.filter(isJobPosting).map((n) => jobPostingToRaw(n, pageUrl))
}
