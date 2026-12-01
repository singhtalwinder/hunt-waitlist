import * as cheerio from 'cheerio'

/** ATS platforms we can recognise but have no adapter for. Naming them in the review queue shows which adapter to build next. */
const UNSUPPORTED_ATS: { name: string; re: RegExp }[] = [
  { name: 'BambooHR', re: /(?:^|[^a-z0-9-])bamboohr\.com/i },
  { name: 'Personio', re: /(?:^|[^a-z0-9-])jobs\.personio\.(de|com)/i },
  { name: 'Teamtailor', re: /(?:^|[^a-z0-9-])teamtailor\.com/i },
  { name: 'Breezy', re: /(?:^|[^a-z0-9-])breezy\.hr/i },
  { name: 'JazzHR', re: /(?:^|[^a-z0-9-])applytojob\.com/i },
  { name: 'Rippling', re: /ats\.rippling\.com\//i },
  { name: 'Jobvite', re: /jobs\.jobvite\.com\//i },
  { name: 'iCIMS', re: /(?:^|[^a-z0-9-])icims\.com/i },
  { name: 'Zoho Recruit', re: /(?:^|[^a-z0-9-])zohorecruit\.(com|eu)/i },
  { name: 'Pinpoint', re: /(?:^|[^a-z0-9-])pinpointhq\.com/i },
  { name: 'Comeet', re: /comeet\.com\/jobs\//i },
  { name: 'Gem', re: /jobs\.gem\.com\//i },
  { name: 'HiBob', re: /(?:^|[^a-z0-9-])careers\.hibob\.com/i },
  { name: 'Freshteam', re: /(?:^|[^a-z0-9-])freshteam\.com/i },
  { name: 'Homerun', re: /(?:^|[^a-z0-9-])homerun\.co/i },
  { name: 'JOIN', re: /join\.com\/companies\//i },
  { name: 'Dayforce', re: /dayforcehcm\.com/i },
  { name: 'Paylocity', re: /recruiting\.paylocity\.com/i },
]

const NO_OPENINGS =
  /\b(no (current |open |available )?(openings|positions|vacancies|roles|jobs)|(don'?t|do not) (currently |have any |have )+(open|openings|positions|vacancies)|not (currently )?(hiring|recruiting)|no open (roles|positions))\b/i

export function unsupportedAts(text: string): string | null {
  return UNSUPPORTED_ATS.find((a) => a.re.test(text))?.name ?? null
}

/** Visible text only: scripts and styles often contain phrases like "no openings" as template strings. */
export function visibleText(html: string): string {
  const $ = cheerio.load(html)
  $('script, style, noscript, template').remove()
  return $('body').text().replace(/\s+/g, ' ')
}

export function saysNoOpenings(html: string): boolean {
  return NO_OPENINGS.test(visibleText(html))
}

/**
 * Why a company with a real careers page still has no readable source. Returns null when the
 * cause is unknown, so the caller falls back to the generic "may need a browser" wording.
 */
export function diagnoseNoSource(pages: { url: string; html: string }[]): string | null {
  const ats = unsupportedAts(pages.map((p) => `${p.url}\n${p.html}`).join('\n'))
  if (ats) return `Careers page uses ${ats}, which has no adapter yet`
  // The careers pages, not the homepage: marketing copy elsewhere says "no more openings" for other reasons.
  if (pages.slice(1).some((p) => saysNoOpenings(p.html))) return 'Careers page says there are no open roles right now'
  return null
}
