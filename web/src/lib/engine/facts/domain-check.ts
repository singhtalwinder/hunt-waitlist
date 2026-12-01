/**
 * Does a company's stored domain actually belong to it? Seeding guessed domains from names, so some companies point at
 * an unrelated site (Cohere → coherentmarketinsights.com), and everything we read from that site is about the wrong
 * company. These checks are cheap and deterministic; whatever they cannot vouch for goes to a grounded search.
 */
import { rootDomain } from '../text'

/** Words that appear in a company's name or site label without making it a different company. */
const AFFIXES = ['hq', 'app', 'inc', 'labs', 'lab', 'ai', 'io', 'get', 'try', 'join', 'the', 'go', 'hello', 'corp', 'group', 'co', 'team', 'tech', 'technologies', 'systems', 'software', 'global', 'health', 'bio', 'security']
const LEGAL = /\b(inc|llc|ltd|limited|corp|corporation|gmbh|plc|sa|ag|bv|co|company|holdings)\.?$/i

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(LEGAL, '')
    .replace(/[^a-z0-9]/g, '')
}

/** The board name in an ATS job URL (`jobs.ashbyhq.com/cursor/…` → `cursor`), or null for a company's own site. */
export function atsSlug(url: string | null | undefined): string | null {
  if (!url) return null
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const host = u.hostname.toLowerCase()
  const first = u.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? null
  if (/(^|\.)(ashbyhq\.com|greenhouse\.io|lever\.co|smartrecruiters\.com|workable\.com|jobvite\.com|rippling\.com|gem\.com|dover\.com|pinpointhq\.com|join\.com)$/.test(host)) {
    if (host.startsWith('apply.workable.com') && first === 'j') return null
    return first && first !== 'embed' ? first : null
  }
  const sub = host.match(/^([a-z0-9-]+)\.(breezy\.hr|recruitee\.com|bamboohr\.com|teamtailor\.com|myworkdayjobs\.com|personio\.(?:de|com)|workable\.com|jobs\.personio\.de)$/)
  return sub && !['www', 'jobs', 'careers', 'apply'].includes(sub[1]) ? sub[1] : null
}

/** The registrable label of a domain: `stripe.com` → `stripe`, `cerebra.sa` → `cerebra`, `bbc.co.uk` → `bbc`. */
export function domainLabel(domain: string): string {
  const root = rootDomain(domain) ?? domain.toLowerCase()
  return root.split('.')[0].replace(/[^a-z0-9]/g, '')
}

/** True when the domain's name is the company's name (or its ATS board name), allowing common affixes: `acmehq`, `getacme`. */
export function labelMatches(names: (string | null | undefined)[], domain: string): boolean {
  const label = domainLabel(domain)
  if (!label) return false
  for (const raw of names) {
    const n = raw ? normalizeName(raw) : ''
    if (n.length < 2) continue
    if (label === n) return true
    for (const a of AFFIXES) if (label === n + a || label === a + n) return true
    // "Perplexity AI" → "perplexity": the name carries the affix instead.
    for (const a of AFFIXES) if (n === label + a || n === a + label) return true
  }
  return false
}
