/**
 * What a company says about itself, gathered cheaply and without a model: its homepage text, its About page, the
 * "© Company Inc., City" footer, and the schema.org `Organization` data many sites publish (founding date, employee
 * count, address). The first three tell the model which company a domain is. The last is first-party structured
 * data, so where it exists it overrides the model (see `aggregateCompanyFacts`).
 */
import * as cheerio from 'cheerio'
import { countryFromName } from '@/lib/candidate/countries'
import { isPlaceholderDomain } from '@/lib/companies/identity'
import { fetchHtml } from '../http'

export const SIZE_BANDS = ['1-10', '11-50', '51-200', '201-1000', '1001-10000', '10000+'] as const
export type SizeBand = (typeof SIZE_BANDS)[number]

/** Highest headcount in each band. A company cannot have more open roles than people, which is the one hard check on size. */
export const SIZE_BAND_MAX: Record<SizeBand, number> = { '1-10': 10, '11-50': 50, '51-200': 200, '201-1000': 1000, '1001-10000': 10_000, '10000+': Infinity }

export function sizeBandFor(employees: number): SizeBand {
  if (employees <= 10) return '1-10'
  if (employees <= 50) return '11-50'
  if (employees <= 200) return '51-200'
  if (employees <= 1000) return '201-1000'
  if (employees <= 10_000) return '1001-10000'
  return '10000+'
}

export interface OrgData {
  foundedYear: number | null
  employees: number | null
  city: string | null
  country: string | null
}

const ORG_TYPE = /(Organization|Corporation|LocalBusiness|NGO|School|University|Hospital|Company|Store|Restaurant|Hotel|Bank)/

const asArray = <T,>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v])
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

function employeesFrom(v: unknown): number | null {
  if (typeof v === 'number') return v > 0 ? v : null
  if (typeof v === 'string') {
    const n = Number(v.replace(/[,\s]/g, ''))
    return Number.isFinite(n) && n > 0 ? n : null
  }
  if (v && typeof v === 'object') {
    const o = v as { value?: unknown; minValue?: unknown; maxValue?: unknown }
    const lo = employeesFrom(o.minValue)
    const hi = employeesFrom(o.maxValue)
    if (lo && hi) return Math.round((lo + hi) / 2)
    return employeesFrom(o.value) ?? lo ?? hi
  }
  return null
}

/**
 * The first schema.org organisation in the page's JSON-LD, reduced to the four facts we use. Returns null when the
 * page has none, or when it says nothing we can use. Values are only kept when they are plausible.
 */
export function orgFromJsonLd(html: string, now = new Date()): OrgData | null {
  const $ = cheerio.load(html)
  const nodes: Record<string, unknown>[] = []
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).contents().text()) as unknown
      for (const item of asArray(parsed)) {
        if (item && typeof item === 'object') {
          nodes.push(item as Record<string, unknown>)
          for (const g of asArray((item as { '@graph'?: unknown })['@graph'])) if (g && typeof g === 'object') nodes.push(g as Record<string, unknown>)
        }
      }
    } catch {
      // A malformed block is common and says nothing about the others.
    }
  })
  for (const node of nodes) {
    const types = asArray(node['@type'] as string | string[] | undefined).map(String)
    if (!types.some((t) => ORG_TYPE.test(t))) continue

    const year = Number(text(node.foundingDate)?.match(/\b(1[5-9]\d\d|20\d\d)\b/)?.[1])
    const address = asArray(node.address as Record<string, unknown> | undefined).find((a) => a && typeof a === 'object') as Record<string, unknown> | undefined
    const countryRaw = address?.addressCountry
    const countryText = text(countryRaw) ?? text((countryRaw as { name?: unknown } | undefined)?.name)
    const country = countryText ? (/^[A-Za-z]{2}$/.test(countryText) ? countryText.toUpperCase() : countryFromName(countryText)) : null
    const org: OrgData = {
      foundedYear: Number.isFinite(year) && year <= now.getUTCFullYear() ? year : null,
      employees: employeesFrom(node.numberOfEmployees),
      city: text(address?.addressLocality)?.slice(0, 80) ?? null,
      country,
    }
    if (org.foundedYear || org.employees || org.city || org.country) return org
  }
  return null
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** Visible body text with navigation, scripts and footers removed, capped. */
export function visibleText(html: string, max: number): string {
  const $ = cheerio.load(html)
  $('script, style, noscript, svg, iframe, nav, header, footer, form').remove()
  return clean($('main').text() || $('body').text()).slice(0, max)
}

/** The line most sites end with: "© 2024 Acme Inc. 100 Main St, Springfield". Often the only place a legal name and city appear. */
export function footerLine(html: string): string | null {
  const $ = cheerio.load(html)
  const footer = clean($('footer').last().text())
  const hit = footer.match(/(?:©|&copy;|copyright)[^|•]{4,160}/i)
  return hit ? clean(hit[0]).slice(0, 160) : null
}

function aboutLink(html: string, base: string): string | null {
  const $ = cheerio.load(html)
  let found: string | null = null
  $('a[href]').each((_, el) => {
    if (found) return
    try {
      const url = new URL($(el).attr('href') ?? '', base)
      if (url.host.replace(/^www\./, '') === new URL(base).host.replace(/^www\./, '') && /^\/(about|about-us|company|who-we-are|our-story|about-company)\/?$/i.test(url.pathname)) found = url.toString()
    } catch {
      // not a usable link
    }
  })
  return found
}

export interface CompanyEvidence {
  /** Text for the model: what the site says about itself. Null when the site couldn't be read at all. */
  text: string | null
  org: OrgData | null
}

/** Reads the homepage and, if linked, the About page. Never throws: a site that won't load just yields no evidence. */
export async function fetchEvidence(domain: string): Promise<CompanyEvidence> {
  if (isPlaceholderDomain(domain)) return { text: null, org: null }
  try {
    const home = await fetchHtml(`https://${domain}`, { retries: 0, timeoutMs: 10_000 })
    const $ = cheerio.load(home.body)
    const head = [$('title').first().text(), $('meta[name="description"]').attr('content') ?? $('meta[property="og:description"]').attr('content'), $('h1').first().text()]
      .map(clean)
      .filter((t, i, all) => t && all.indexOf(t) === i)
      .join(' | ')
      .slice(0, 500)

    const parts = [head ? `Title and description: ${head}` : '']
    const body = visibleText(home.body, 700)
    if (body.length > 80) parts.push(`Homepage text: ${body}`)

    let org = orgFromJsonLd(home.body)
    const link = aboutLink(home.body, home.url)
    if (link) {
      const about = await fetchHtml(link, { retries: 0, timeoutMs: 8000 }).catch(() => null)
      if (about) {
        const aboutText = visibleText(about.body, 800)
        if (aboutText.length > 80) parts.push(`About page: ${aboutText}`)
        org ??= orgFromJsonLd(about.body)
      }
    }
    const footer = footerLine(home.body)
    if (footer) parts.push(`Footer: ${footer}`)
    if (org) {
      const known = [org.foundedYear && `founded ${org.foundedYear}`, org.employees && `${org.employees} employees`, org.city && org.city, org.country && org.country].filter(Boolean)
      parts.push(`Structured data on the site: ${known.join(', ')}`)
    }
    const joined = parts.filter(Boolean).join('\n')
    return { text: joined.length >= 15 ? joined.slice(0, 2200) : null, org }
  } catch {
    return { text: null, org: null }
  }
}
