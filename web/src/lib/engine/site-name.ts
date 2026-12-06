import * as cheerio from 'cheerio'
import { cleanText } from './text'

/** Titles that name the page, a bot wall or an error rather than the company. */
const GENERIC = new Set([
  'home',
  'homepage',
  'home page',
  'start',
  'startseite',
  'accueil',
  'inicio',
  'welcome',
  'willkommen',
  'index',
  'client challenge',
  'just a moment...',
  'just a moment',
  'attention required!',
  'attention required',
  'access denied',
  'forbidden',
  'error',
  'not found',
  'page not found',
  '403 forbidden',
  '404 not found',
])
const MAX_WORDS = 6
/** A title part that doesn't match the domain must be this short to be taken as the name: longer ones are slogans. */
const MAX_UNMATCHED_WORDS = 4

const fold = (s: string, umlauts: boolean) =>
  (umlauts ? s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss') : s.toLowerCase())
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')

function matchesDomain(part: string, label: string): boolean {
  if (label.length < 3) return false
  return [fold(part, true), fold(part, false)].some((p) => p.length >= 2 && (p === label || p.startsWith(label) || label.startsWith(p)))
}

function usable(part: string): boolean {
  return part.length >= 2 && !GENERIC.has(part.toLowerCase()) && part.split(/\s+/).length <= MAX_WORDS
}

/**
 * The company's name from its homepage, or `fallback`. Prefers a part of the site name or title that matches the domain
 * ("Garagentore, Haustüren | Hörmann" on hoermann.de is Hörmann), then the declared site name, then a short title. A
 * generic title ("Home", "Startseite") or a bot wall ("Client Challenge") is never a name.
 */
export function siteName(html: string, domain: string, fallback: string): string {
  const $ = cheerio.load(html)
  const label = fold(domain.replace(/^www\./, '').split('.')[0], false)
  const split = (s: string | undefined) => (cleanText(s, 200) ?? '').split(/\s[|–—·»:•-]\s/).map((p) => p.trim()).filter(usable)
  const declared = [...split($('meta[property="og:site_name"]').attr('content')), ...split($('meta[name="application-name"]').attr('content'))]
  const title = split($('title').first().text())
  const pick = [...declared, ...title].find((p) => matchesDomain(p, label)) ?? declared[0] ?? title.find((p) => p.split(/\s+/).length <= MAX_UNMATCHED_WORDS)
  return (pick && cleanText(pick, 80)) || fallback
}
