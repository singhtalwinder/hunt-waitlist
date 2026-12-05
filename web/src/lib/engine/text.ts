import { createHash } from 'node:crypto'
import * as cheerio from 'cheerio'

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
  bull: '•',
  middot: '·',
  eacute: 'é',
}

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === '#') {
      const code = entity[1]?.toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match
  })
}

/** Converts job-description HTML into readable plain text, keeping paragraph and list breaks. */
export function htmlToText(html: string | null | undefined): string | null {
  if (!html) return null
  let source = html
  // Some ATS APIs (Greenhouse) return HTML that is itself entity-encoded.
  if (/&lt;\/?[a-z]/i.test(source) && !/<\/?[a-z][^>]*>/i.test(source)) {
    source = decodeEntities(source)
  }
  const $ = cheerio.load(source)
  $('script, style, noscript').remove()
  $('br').replaceWith('\n')
  $('li').each((_, el) => {
    $(el).prepend('• ')
  })
  $('p, div, li, h1, h2, h3, h4, h5, h6, tr, section, ul, ol').each((_, el) => {
    $(el).append('\n')
  })
  const text = decodeEntities($.root().text())
    .replace(/\r/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return text || null
}

export function cleanText(value: unknown, max = 2000): string | null {
  if (value === null || value === undefined) return null
  const text = decodeEntities(String(value)).replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, max) : null
}

/** Pages often prefix the role with a field label ("Title: Engineer"). Keep the role, drop the label. */
export function stripTitleLabel(title: string): string {
  const next = title.replace(/^(title|job title|job name|position|role|vacancy)\s*[:\-–—]\s*/i, '').trim()
  return next.length >= 2 ? next : title.trim()
}

const TRACKING_PARAMS = /^(utm_|gh_src|gh_jid_src|lever-source|source|ref|src|trk|fbclid|gclid)/i

/** Canonical form of a job URL for matching across scrapes. */
export function normalizeUrl(input: string): string {
  try {
    const u = new URL(input)
    u.hash = ''
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '')
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.test(key)) u.searchParams.delete(key)
    }
    u.searchParams.sort()
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) u.pathname = u.pathname.replace(/\/+$/, '')
    return u.toString()
  } catch {
    return input.trim()
  }
}

export function absoluteUrl(href: string, base: string): string | null {
  try {
    const u = new URL(href, base)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

/** Labels that sit under a country TLD as a public suffix: co.uk, com.au, or.jp, org.cn, gob.mx … */
const SECOND_LEVEL_SUFFIXES = new Set([
  'co', 'com', 'org', 'net', 'edu', 'gov', 'ac', 'or', 'ne', 'go', 'gob', 'mil', 'ltd', 'plc', 'sch', 'gen', 'nom', 'biz', 'info', 'asn', 'id',
])

/** Registrable-ish domain: strips www and common subdomains like careers./jobs. */
export function rootDomain(input: string): string | null {
  try {
    const host = (input.includes('://') ? new URL(input).hostname : input).toLowerCase().replace(/^www\./, '')
    const parts = host.split('.')
    if (parts.length <= 2) return host
    const [second, tld] = parts.slice(-2)
    const isPublicSuffix =
      tld.length === 2 && (SECOND_LEVEL_SUFFIXES.has(second) || (tld === 'us' && second.length === 2))
    return parts.slice(isPublicSuffix ? -3 : -2).join('.')
  } catch {
    return null
  }
}

export function toIsoDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  const date =
    typeof value === 'number'
      ? new Date(value > 1e12 ? value : value * 1000)
      : new Date(String(value))
  const time = date.getTime()
  if (!Number.isFinite(time)) return null
  // Reject absurd dates (before 2000 or more than a week in the future).
  if (time < Date.UTC(2000, 0, 1) || time > Date.now() + 7 * 864e5) return null
  return date.toISOString()
}

export function toInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^\d.]/g, ''))
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}
