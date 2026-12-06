/**
 * Places to find companies we don't track yet. Every adapter returns plain candidates; nothing
 * here touches the database, and nothing is trusted until `evaluateCandidate` proves a job source.
 */
import * as cheerio from 'cheerio'
import { findAtsFingerprints, recipeFromFingerprint } from '../ats/fingerprint'
import type { WorkdayConfig } from '../ats/workday'
import { NOISE_DOMAINS } from '../extract/html'
import { fetchHtml, fetchJson, httpFetch, mapLimit } from '../http'
import { industryFromLabel, type Industry } from '../industry'
import { parseLocation, regionForCountry, type MarketRegion } from '../location'
import { cleanText, rootDomain } from '../text'
import type { Recipe } from '../types'
import { industrySeeds, SEED_BOARDS } from './industry-seeds'
import { listingScore } from './urls'

export type CandidateSource = 'hn_hiring' | 'simplify' | 'remote_in_tech' | 'industry_seeds' | 'wikidata' | 'a16z' | 'sec' | 'jobposting'
export type CandidateRegion = MarketRegion | 'unknown'

export interface SourceCandidate {
  /** Known when the source says what the company does; otherwise classified during evaluation. */
  industry?: Industry
  name: string
  /** Known when the source links the company's own site; otherwise resolved from the name. */
  domain: string | null
  website?: string
  careersUrl?: string
  /** An ATS board the source already points at; proven during evaluation. */
  hint?: Recipe
  region: CandidateRegion
  /** ISO country, when the source states it (Wikidata does). */
  country?: string
  /** Listed on a stock exchange: a large employer, whatever source found it. */
  listed?: boolean
  /** Other spellings to try when the name alone finds no website ("Uber Technologies" -> "Uber"). */
  aliases?: string[]
  from: CandidateSource
}

/** One key per ATS board, so the same board is never added twice under different names. */
export function boardKey(recipe: Pick<Recipe, 'method' | 'atsSlug' | 'config'>): string {
  if (recipe.method === 'workday' || recipe.method === 'oracle') {
    const c = recipe.config as unknown as WorkdayConfig
    return `${recipe.method}:${c.host}/${c.site}`.toLowerCase()
  }
  return `${recipe.method}:${recipe.atsSlug}`.toLowerCase()
}

/** A seeded board as a recipe: given as one, or read from its URL. Null when there is none or no adapter reads the URL. */
export function seedBoardRecipe(board: string | Recipe | undefined): Recipe | null {
  if (!board) return null
  return typeof board === 'string' ? recipeFromUrl(board) : board
}

export function recipeFromUrl(url: string): Recipe | null {
  const [fp] = findAtsFingerprints(url)
  return fp ? recipeFromFingerprint(fp) : null
}

const normalizeName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Among the suggestions whose name is exactly the company's, the first one listed (the suggestions come most popular
 * first), unless it is a regional twin of a `.com` further down: "Amazon" lists amazon.fr before amazon.com, and a
 * company's own `.com` is the one to track. Only the same name under another extension is swapped, never a different
 * site, so Alphabet stays abc.xyz and does not become the unrelated alphabet.com.
 */
export function pickDomainMatch(suggestions: { name: string; domain: string }[], name: string): string | null {
  const wanted = normalizeName(name)
  const matches = suggestions.filter((d) => d.domain && normalizeName(d.name) === wanted)
  if (!matches.length) return null
  const first = rootDomain(matches[0].domain) ?? matches[0].domain
  if (first.endsWith('.com') && first.split('.').length === 2) return first
  const label = first.split('.')[0]
  const twin = matches.map((m) => rootDomain(m.domain) ?? m.domain).find((d) => d.split('.')[0] === label && d.endsWith('.com') && d.split('.').length === 2)
  return twin ?? first
}

/** Exact-name lookup only: prefix matches pick unrelated companies ("Indeed Flex" -> ineedamortgage.net). */
export async function resolveDomain(name: string): Promise<string | null> {
  try {
    const { data } = await fetchJson<{ name: string; domain: string }[]>(
      `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(name)}`,
      { retries: 1, timeoutMs: 10_000 },
    )
    return pickDomainMatch(data, name)
  } catch {
    return null
  }
}

/** Where a YC company says it is based (its `regions` list). The first match wins, so the US, UK and Europe come before the rest. */
export function ycRegion(regions: string[] | null | undefined): MarketRegion | null {
  const text = (regions ?? []).join('|')
  if (/United Kingdom/.test(text)) return 'uk'
  if (/Europe/.test(text)) return 'eu'
  if (/United States/.test(text)) return 'us'
  return /Canada|Asia|Africa|Latin America|South America|Oceania|Middle East|Australia|New Zealand|Israel|India|Singapore|Brazil|Mexico/.test(text) ? 'other' : null
}

// ---------------------------------------------------------------------------
// Andreessen Horowitz portfolio: every company a16z lists, with its own website
// ---------------------------------------------------------------------------

const A16Z_PORTFOLIO_URL = 'https://a16z.com/portfolio/'
const A16Z_OWN = /^(a16z|a16zcrypto)\.com$/i

interface A16zRecord {
  name?: unknown
  title?: unknown
  post_title?: unknown
  web?: unknown
  url?: unknown
  company_url?: unknown
  external_url?: unknown
  acquirer?: unknown
  stages?: unknown
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
}

function a16zRecords(html: string): A16zRecord[] {
  const attr = html.match(/data-companies="([^"]*)"/)
  if (attr) {
    try {
      const parsed = JSON.parse(decodeHtmlEntities(attr[1])) as unknown
      if (Array.isArray(parsed) && parsed.length) return parsed as A16zRecord[]
    } catch {
      // The page still embeds the same list on window; try that next.
    }
  }
  const marker = 'window.a16z_portfolio_companies ='
  const start = html.indexOf(marker)
  if (start < 0) return []
  const rest = html.slice(start + marker.length).trimStart()
  const end = rest.indexOf(';</script>')
  if (end < 0) return []
  try {
    const parsed = JSON.parse(rest.slice(0, end)) as unknown
    return Array.isArray(parsed) ? (parsed as A16zRecord[]) : []
  } catch {
    return []
  }
}

function a16zStages(stages: unknown): string[] {
  if (Array.isArray(stages)) return stages.map((s) => String(s).trim()).filter(Boolean)
  if (typeof stages === 'string' && stages.trim()) return stages.split(/[;,]/).map((s) => s.trim()).filter(Boolean)
  return []
}

function a16zAcquired(row: A16zRecord): boolean {
  if (typeof row.acquirer === 'string' && row.acquirer.trim()) return true
  return a16zStages(row.stages).some((s) => /^m\s*&\s*a$/i.test(s) || /^acquired$/i.test(s))
}

function a16zWebsite(row: A16zRecord): string | null {
  for (const raw of [row.company_url, row.web, row.external_url, row.url]) {
    if (typeof raw !== 'string' || !raw.trim()) continue
    const value = raw.trim()
    const domain = rootDomain(value.includes('://') ? value : `https://${value}`)
    if (!domain || A16Z_OWN.test(domain) || NOISE_DOMAINS.test(domain)) continue
    return value.includes('://') ? value : `https://${value}`
  }
  return null
}

/**
 * Companies from a16z's public portfolio page. Acquired listings are dropped (the careers page
 * belongs to someone else); IPOs stay. Evaluation still has to prove a job source on the company's site.
 */
export function parseA16zPortfolio(html: string): SourceCandidate[] {
  const out = new Map<string, SourceCandidate>()
  for (const row of a16zRecords(html)) {
    if (a16zAcquired(row)) continue
    const name = cleanText(String(row.name || row.title || row.post_title || ''), 80)
    const website = a16zWebsite(row)
    const domain = website ? rootDomain(website) : null
    if (!name || !domain || out.has(domain)) continue
    out.set(domain, { name, domain, website: `https://${domain}`, region: 'unknown', from: 'a16z' })
  }
  return [...out.values()]
}

/** a16z's portfolio page. Fails loudly if the embed disappeared, so we notice instead of ingesting nothing. */
export async function fetchA16z(): Promise<SourceCandidate[]> {
  const res = await fetchHtml(A16Z_PORTFOLIO_URL, { retries: 1, timeoutMs: 60_000 })
  const found = parseA16zPortfolio(res.body)
  if (!found.length) throw new Error('a16z portfolio page parsed to zero companies')
  return found
}

function marketRegion(text: string): CandidateRegion {
  const [region] = parseLocation(text).regions
  return region ?? 'unknown'
}

// ---------------------------------------------------------------------------
// Hacker News "Who is hiring?"
// ---------------------------------------------------------------------------

const HN_EXTRA_NOISE = /(^|\.)(ycombinator|wellfound|angel|lnkd|goo\.gl|docs\.google|notion|airtable|forms\.gle|archive|substack|twitch|bsky|mastodon|linktr)\./i

/**
 * Parses one top-level "Who is hiring?" comment. The convention is a header line
 * "Company | Role | Location | REMOTE | link" followed by free text.
 */
export function parseHnPost(html: string): SourceCandidate | null {
  const header = html.split(/<p>/i)[0]
  const headerText = cleanText(cheerio.load(`<div>${header}</div>`)('div').text(), 400) ?? ''
  const parts = headerText.split('|').map((p) => p.trim())
  if (parts.length < 3) return null

  const name = cleanText(parts[0].replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/\bis hiring\b.*$/i, ''), 60)
  if (!name || name.length < 2 || /^https?:/i.test(name) || name.split(/\s+/).length > 6) return null

  const hrefs = (fragment: string) => {
    const $ = cheerio.load(`<div>${fragment}</div>`)
    return $('a[href]').map((_, el) => $(el).attr('href') ?? '').get()
  }
  const headerLinks = hrefs(header)
  const bodyLinks = hrefs(html)

  const region = marketRegion(parts.slice(1).join(' '))
  const base = { name, region, from: 'hn_hiring' as const }

  const own = (url: string) => {
    if (!/^https?:\/\//i.test(url)) return false
    const d = rootDomain(url)
    return !!d && !NOISE_DOMAINS.test(d) && !HN_EXTRA_NOISE.test(`${d}.`) && /\.[a-z]{2,}$/i.test(d) && !findAtsFingerprints(url).length
  }
  // A link in the header is the company's own; a link buried in the body must at least resemble the name.
  const nameKey = normalizeName(name)
  const site =
    headerLinks.find(own) ??
    bodyLinks.find((u) => {
      if (!own(u)) return false
      const label = normalizeName((rootDomain(u) ?? '').split('.')[0])
      return label.length >= 3 && (nameKey.includes(label) || label.includes(nameKey))
    })
  if (site) {
    const domain = rootDomain(site)!
    // Posts often deep-link one role with tracking params. Keep only a link to the list of jobs; discovery finds the rest.
    const careers = listingScore(site) > 0 ? site.replace(/[?#].*$/, '') : undefined
    return { ...base, domain, website: `https://${domain}`, careersUrl: careers }
  }

  const ats = [...headerLinks, ...bodyLinks].map(recipeFromUrl).find((r): r is Recipe => !!r)
  return ats ? { ...base, domain: null, hint: ats } : null
}

interface HnItem {
  children?: { text?: string | null; children?: unknown[] }[]
}

/** Companies from the most recent "Ask HN: Who is hiring?" threads. */
export async function fetchHnHiring(threads = 3): Promise<SourceCandidate[]> {
  const { data: search } = await fetchJson<{ hits: { objectID: string; title: string }[] }>(
    'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=12',
    { retries: 1 },
  )
  const ids = search.hits.filter((h) => /who is hiring/i.test(h.title)).slice(0, threads).map((h) => h.objectID)
  const out = new Map<string, SourceCandidate>()
  const settled = await mapLimit(ids, 2, async (id) => (await fetchJson<HnItem>(`https://hn.algolia.com/api/v1/items/${id}`, { retries: 1, timeoutMs: 60_000 })).data)
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue
    for (const comment of s.value.children ?? []) {
      const candidate = comment.text ? parseHnPost(comment.text) : null
      if (!candidate) continue
      const key = candidate.domain ?? (candidate.hint ? boardKey(candidate.hint) : normalizeName(candidate.name))
      if (!out.has(key)) out.set(key, candidate)
    }
  }
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// Simplify job listings (new grad + internships): every listing links its ATS
// ---------------------------------------------------------------------------

export interface SimplifyListing {
  company_name?: string
  url?: string
  active?: boolean
  is_visible?: boolean
  locations?: string[]
}

/** One candidate per ATS board with an active listing anywhere. Boards already tracked are skipped. */
export function simplifyCandidates(listings: SimplifyListing[], knownBoards: ReadonlySet<string>): SourceCandidate[] {
  const out = new Map<string, SourceCandidate>()
  for (const l of listings) {
    if (!l.company_name || !l.url || l.active === false || l.is_visible === false) continue
    const recipe = recipeFromUrl(l.url)
    if (!recipe) continue
    const key = boardKey(recipe)
    if (knownBoards.has(key) || out.has(key)) continue
    const region = marketRegion((l.locations ?? []).join('; '))
    if (region === 'unknown') continue
    out.set(key, { name: l.company_name, domain: null, hint: recipe, region, from: 'simplify' })
  }
  return [...out.values()]
}

const SIMPLIFY_FEEDS = [
  'https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json',
  'https://raw.githubusercontent.com/SimplifyJobs/Summer2026-Internships/dev/.github/scripts/listings.json',
]

export async function fetchSimplify(knownBoards: ReadonlySet<string>): Promise<SourceCandidate[]> {
  const listings: SimplifyListing[] = []
  for (const url of SIMPLIFY_FEEDS) {
    try {
      listings.push(...(await fetchJson<SimplifyListing[]>(url, { retries: 1, timeoutMs: 60_000 })).data)
    } catch {
      // One feed being renamed or down should not lose the other.
    }
  }
  return simplifyCandidates(listings, knownBoards)
}

// ---------------------------------------------------------------------------
// Remote In Tech: a community directory that lists each company's careers page
// ---------------------------------------------------------------------------

export function parseRemoteInTech(markdown: string): SourceCandidate | null {
  const front = markdown.match(/^---\n([\s\S]*?)\n---/)?.[1]
  if (!front) return null
  const field = (key: string) => front.match(new RegExp(`^${key}:\\s*"?([^"\\n]+?)"?\\s*$`, 'm'))?.[1]?.trim() ?? null
  const name = field('title')
  const website = field('website')
  const domain = website ? rootDomain(website) : null
  if (!name || !domain) return null
  const careers = field('careers_url')
  return { name, domain, website: `https://${domain}`, careersUrl: careers && /^https?:\/\//.test(careers) ? careers : undefined, region: 'unknown', from: 'remote_in_tech' }
}

export async function fetchRemoteInTech(): Promise<SourceCandidate[]> {
  const { data: tree } = await fetchJson<{ tree: { path: string }[] }>(
    'https://api.github.com/repos/remoteintech/remote-jobs/git/trees/main?recursive=1',
    { retries: 1, timeoutMs: 30_000, headers: { Accept: 'application/vnd.github+json' } },
  )
  const files = tree.tree.map((t) => t.path).filter((p) => /^src\/companies\/[^/]+\.md$/.test(p))
  const settled = await mapLimit(files, 8, async (path) => {
    const res = await httpFetch(`https://raw.githubusercontent.com/remoteintech/remote-jobs/main/${path}`, { retries: 1, timeoutMs: 15_000 })
    return parseRemoteInTech(res.body)
  })
  return settled.flatMap((s) => (s.status === 'fulfilled' && s.value ? [s.value] : []))
}

// ---------------------------------------------------------------------------
// Curated employers outside software
// ---------------------------------------------------------------------------

/** Major banks, hospitals, retailers, manufacturers, universities and so on, tagged by industry. */
export function fetchIndustrySeeds(): SourceCandidate[] {
  return industrySeeds().flatMap((s) => {
    const domain = rootDomain(s.domain)
    if (!domain) return []
    const hint = seedBoardRecipe(SEED_BOARDS[s.domain.toLowerCase()])
    return [{ name: s.name, domain, website: `https://${s.domain}`, region: s.region, industry: s.industry, ...(hint ? { hint } : {}), from: 'industry_seeds' as const }]
  })
}

// ---------------------------------------------------------------------------
// Wikidata: employers of every size and industry, with their own website
// ---------------------------------------------------------------------------

/**
 * Wikidata country ids, in groups small enough that one query finishes before the public endpoint's timeout and
 * stays under its row limit (the biggest single-country groups are on their own). The rest of the world is split by
 * area; between them they cover about 100 countries, and employers elsewhere arrive through the other sources.
 */
const WIKIDATA_GROUPS: { region: MarketRegion; name: string; countries: string[] }[] = [
  { region: 'us', name: 'US', countries: ['Q30'] },
  { region: 'uk', name: 'UK', countries: ['Q145'] },
  // DE FR NL ES IT SE DK FI NO IE BE AT CH PL PT CZ GR HU RO LU
  { region: 'eu', name: 'Europe', countries: ['Q183', 'Q142', 'Q55', 'Q29', 'Q38', 'Q34', 'Q35', 'Q33', 'Q20', 'Q27', 'Q31', 'Q40', 'Q39', 'Q36', 'Q45', 'Q213', 'Q41', 'Q28', 'Q218', 'Q32'] },
  // CA MX BR AR CO CL PE UY CR PA DO EC GT VE BO PY JM TT
  { region: 'other', name: 'Americas', countries: ['Q16', 'Q96', 'Q155', 'Q414', 'Q739', 'Q298', 'Q419', 'Q77', 'Q800', 'Q804', 'Q786', 'Q736', 'Q774', 'Q717', 'Q750', 'Q733', 'Q766', 'Q754'] },
  // JP KR TW HK AU NZ
  { region: 'other', name: 'East Asia and Oceania', countries: ['Q17', 'Q884', 'Q865', 'Q8646', 'Q408', 'Q664'] },
  { region: 'other', name: 'China', countries: ['Q148'] },
  { region: 'other', name: 'India', countries: ['Q668'] },
  // SG PH MY ID TH VN PK BD LK NP KH MM MN BN
  { region: 'other', name: 'South and Southeast Asia', countries: ['Q334', 'Q928', 'Q833', 'Q252', 'Q869', 'Q881', 'Q843', 'Q902', 'Q854', 'Q837', 'Q424', 'Q836', 'Q711', 'Q921'] },
  // AE IL SA TR QA KW BH OM JO IQ LB EG MA TN DZ
  { region: 'other', name: 'Middle East and North Africa', countries: ['Q878', 'Q801', 'Q851', 'Q43', 'Q846', 'Q817', 'Q398', 'Q842', 'Q810', 'Q796', 'Q822', 'Q79', 'Q1028', 'Q948', 'Q262'] },
  // ZA NG KE GH ET TZ UG RW SN CI CM ZM BW NA MU AO MZ ZW
  { region: 'other', name: 'Sub-Saharan Africa', countries: ['Q258', 'Q1033', 'Q114', 'Q117', 'Q115', 'Q924', 'Q1036', 'Q1037', 'Q1041', 'Q1008', 'Q1009', 'Q953', 'Q963', 'Q1030', 'Q1027', 'Q916', 'Q1029', 'Q954'] },
  // UA RS GE AM KZ BA MK AL MD AZ UZ
  { region: 'other', name: 'Eastern Europe and Central Asia', countries: ['Q212', 'Q403', 'Q230', 'Q399', 'Q232', 'Q225', 'Q221', 'Q222', 'Q217', 'Q227', 'Q265'] },
]

/**
 * Wikidata knows an employee count for only a fraction of its companies (Hong Kong: 18 with a count, 192 without), so
 * filtering on size hides most employers, and the small ones are exactly where a market is thin. Two reads cover it:
 *
 * 1. Every company that states an employee count, whatever the number, in bands small enough for the public endpoint.
 * 2. Every company of the usual kinds (business, company, bank, hospital, university...) with a website, with or
 *    without a count, read page by page.
 */
const WIKIDATA_BANDS: [number, number | null][] = [
  [50_000, null],
  [20_000, 50_000],
  [10_000, 20_000],
  [5_000, 10_000],
  [2_500, 5_000],
  [1_000, 2_500],
  [250, 1_000],
  [50, 250],
  [1, 50],
]

/** Kinds of employer, as Wikidata class ids. Each is read on its own because a query over all of them times out in the big countries. */
const WIKIDATA_KINDS: [id: string, name: string][] = [
  ['Q4830453', 'business'],
  ['Q783794', 'company'],
  ['Q891723', 'public company'],
  ['Q5225895', 'public limited company'],
  ['Q6881511', 'enterprise'],
  ['Q161726', 'multinational'],
  ['Q22687', 'bank'],
  ['Q16917', 'hospital'],
  ['Q3918', 'university'],
  ['Q46970', 'airline'],
]

/** Rows per page, and pages read for one kind in one group. Japan's `business` alone is about 24,000 companies. */
const WIKIDATA_PAGE = 3000
const WIKIDATA_MAX_PAGES = 10

const WIKIDATA_SELECT = `SELECT ?name ?website ?industryLabel ?iso WHERE {`
const WIKIDATA_TAIL = `  FILTER NOT EXISTS { ?item wdt:P576 ?dissolved }
  OPTIONAL { ?item rdfs:label ?name . FILTER(lang(?name) = "en") }
  OPTIONAL { ?item wdt:P452 ?industry . ?industry rdfs:label ?industryLabel . FILTER(lang(?industryLabel) = "en") }`

const countryValues = (countries: string[]) => `VALUES ?country { ${countries.map((c) => `wd:${c}`).join(' ')} }`

/** Companies stating an employee count in [min, max). A missing English label is fine: the name falls back to the domain. */
export function wikidataQuery(countries: string[], min: number, max: number | null, limit = 3000): string {
  return `${WIKIDATA_SELECT}
  ?item wdt:P1128 ?employees . FILTER(?employees >= ${min}${max ? ` && ?employees < ${max}` : ''})
  ${countryValues(countries)}
  ?item wdt:P17 ?country .
  ?country wdt:P297 ?iso .
  ?item wdt:P856 ?website .
${WIKIDATA_TAIL}
} LIMIT ${limit}`
}

/** One page of the companies of one kind, with or without an employee count. Ordered so pages don't overlap. */
export function wikidataKindQuery(countries: string[], kind: string, page: number, size = WIKIDATA_PAGE): string {
  return `${WIKIDATA_SELECT}
  ?item wdt:P31 wd:${kind} .
  ${countryValues(countries)}
  ?item wdt:P17 ?country .
  ?country wdt:P297 ?iso .
  ?item wdt:P856 ?website .
${WIKIDATA_TAIL}
} ORDER BY ?item LIMIT ${size} OFFSET ${page * size}`
}

/**
 * One page of every company listed on a stock exchange (about 14,000 with a website). The exchange is the signal, so
 * no class or employee count is needed, and the country comes from the company or, when it has none (about one in
 * eleven), from its headquarters. Listed companies are the large employers, which is why this read runs first and
 * every day instead of rotating with the others.
 */
export function wikidataListedQuery(page: number, size = WIKIDATA_PAGE): string {
  return `${WIKIDATA_SELECT}
  ?item wdt:P414 ?exchange .
  ?item wdt:P856 ?website .
  OPTIONAL { ?item wdt:P17 ?own }
  OPTIONAL { ?item wdt:P159 ?hq . ?hq wdt:P17 ?viaHq }
  BIND(COALESCE(?own, ?viaHq) AS ?country)
  OPTIONAL { ?country wdt:P297 ?iso }
${WIKIDATA_TAIL}
} ORDER BY ?item LIMIT ${size} OFFSET ${page * size}`
}

interface WikidataRow {
  name?: { value: string }
  website?: { value: string }
  industryLabel?: { value: string }
  iso?: { value: string }
}

/** "acme-corp.co.jp" -> "Acme Corp", for companies Wikidata has no English name for. */
function nameFromDomain(domain: string): string {
  return domain
    .split('.')[0]
    .replace(/[-_]+/g, ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
}

/**
 * One candidate per website; a company listed under several industries keeps all of them for classification. Without a
 * `region` (the listed-company read spans every country) each company's region comes from its own country.
 */
export function wikidataCandidates(rows: WikidataRow[], region: MarketRegion | null, options: { listed?: boolean } = {}): SourceCandidate[] {
  const byDomain = new Map<string, { name: string; labels: string[]; country?: string }>()
  for (const row of rows) {
    const domain = row.website?.value ? rootDomain(row.website.value) : null
    if (!domain || NOISE_DOMAINS.test(domain)) continue
    const name = cleanText(row.name?.value, 80) || nameFromDomain(domain)
    if (!name) continue
    const entry = byDomain.get(domain) ?? { name, labels: [] }
    if (row.iso?.value && /^[A-Z]{2}$/.test(row.iso.value)) entry.country ??= row.iso.value
    if (row.industryLabel?.value) entry.labels.push(row.industryLabel.value)
    byDomain.set(domain, entry)
  }
  return [...byDomain].map(([domain, { name, labels, country }]) => ({
    name,
    domain,
    country,
    website: `https://${domain}`,
    region: region ?? (country ? regionForCountry(country) ?? 'other' : 'unknown'),
    industry: industryFromLabel(labels.join(' ; ')) ?? undefined,
    ...(options.listed ? { listed: true } : {}),
    from: 'wikidata' as const,
  }))
}

type WikidataJob = { region: MarketRegion; name: string; countries: string[]; label: string; query: (page: number) => string; paged: boolean }

/** Every query to run: the employee-count bands, then each kind of employer, for every group of countries. */
export function wikidataJobs(): WikidataJob[] {
  return WIKIDATA_GROUPS.flatMap((g) => [
    ...WIKIDATA_BANDS.map(([min, max]): WikidataJob => ({ ...g, label: `${min}+ employees`, paged: false, query: () => wikidataQuery(g.countries, min, max) })),
    ...WIKIDATA_KINDS.map(([kind, label]): WikidataJob => ({ ...g, label, paged: true, query: (page) => wikidataKindQuery(g.countries, kind, page) })),
  ])
}

/**
 * Where a run starts, so a time budget never starves the same queries every day: the regions we are thinnest in come
 * first (the rest of the world, then Europe, then the UK and US, which every other source already covers), and
 * within a region the starting point moves with the date.
 */
export function orderWikidataJobs(jobs: WikidataJob[], day: number): WikidataJob[] {
  const tiers: MarketRegion[] = ['other', 'eu', 'uk', 'us']
  return tiers.flatMap((region) => {
    const tier = jobs.filter((j) => j.region === region)
    const shift = tier.length ? day % tier.length : 0
    return [...tier.slice(shift), ...tier.slice(0, shift)]
  })
}

/**
 * Employers in every country we can name, of every size. Every industry is represented, which is the point: the other
 * sources lean heavily towards software. A query that times out is skipped (the next run starts elsewhere); the
 * source only fails when nothing at all came back. `maxMs` stops starting new queries so the run fits its task.
 */
export async function fetchWikidata(log: (message: string) => void = () => undefined, options: { maxMs?: number; day?: number } = {}): Promise<SourceCandidate[]> {
  const jobs = orderWikidataJobs(wikidataJobs(), options.day ?? Math.floor(Date.now() / 86_400_000))
  const out = new Map<string, SourceCandidate>()
  const started = Date.now()
  let failed = 0
  let skipped = 0
  // A company the listed read finds is marked listed even when another query got to it first.
  const add = (rows: SourceCandidate[], listed = false) => {
    for (const c of rows) {
      const earlier = out.get(c.domain!)
      if (!earlier) out.set(c.domain!, c)
      else if (listed) earlier.listed = true
    }
  }
  // Every company on a stock exchange, every run: the large employers come first and never wait on the rotation.
  for (let page = 0; page < WIKIDATA_MAX_PAGES; page += 1) {
    try {
      const { data } = await fetchJson<{ results: { bindings: WikidataRow[] } }>(
        `https://query.wikidata.org/sparql?query=${encodeURIComponent(wikidataListedQuery(page))}`,
        { retries: 1, timeoutMs: 90_000, headers: { Accept: 'application/sparql-results+json' } },
      )
      const rows = data.results.bindings
      add(wikidataCandidates(rows, null, { listed: true }), true)
      if (rows.length < WIKIDATA_PAGE) break
    } catch (err) {
      failed += 1
      log(`wikidata listed companies page ${page + 1}: ${String(err).slice(0, 100)}`)
      break
    }
  }
  // The public endpoint asks for low concurrency.
  await mapLimit(jobs, 2, async (job) => {
    if (options.maxMs && Date.now() - started > options.maxMs) {
      skipped += 1
      return
    }
    for (let page = 0; page < (job.paged ? WIKIDATA_MAX_PAGES : 1); page += 1) {
      try {
        const { data } = await fetchJson<{ results: { bindings: WikidataRow[] } }>(
          `https://query.wikidata.org/sparql?query=${encodeURIComponent(job.query(page))}`,
          { retries: 1, timeoutMs: 90_000, headers: { Accept: 'application/sparql-results+json' } },
        )
        const rows = data.results.bindings
        add(wikidataCandidates(rows, job.region))
        // A short page is the last one.
        if (rows.length < WIKIDATA_PAGE) break
      } catch (err) {
        failed += 1
        log(`wikidata ${job.name} ${job.label}${job.paged ? ` page ${page + 1}` : ''}: ${String(err).slice(0, 100)}`)
        break
      }
    }
  })
  if (skipped) log(`wikidata: ${skipped} queries left for the next run (time budget)`)
  if (!out.size && failed) throw new Error(`Wikidata returned nothing (${failed} queries failed)`)
  return [...out.values()]
}

// ---------------------------------------------------------------------------
// SEC EDGAR: every company listed on Nasdaq or NYSE, largest first
// ---------------------------------------------------------------------------

const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers_exchange.json'
/** The SEC asks automated clients to say who they are. */
const secUserAgent = () => `Hunt job-board research ${process.env.ALERT_EMAIL ?? ''}`.trim()
const SEC_EXCHANGES = new Set(['Nasdaq', 'NYSE'])
/** Funds and shells list under a ticker too, but they employ nobody. */
const SEC_NOT_AN_EMPLOYER = /\b(ETF|ETN|Fund|Funds|Acquisition|SPAC|Index|Bitcoin|Ethereum|Physical (Gold|Silver|Platinum|Palladium)|Gold Trust|Silver Trust|Royalty Trust)\b/i
const SEC_LEGAL_SUFFIX = /[\s,]+(incorporated|inc|corporation|corp|company|co|limited|ltd|plc|llc|lp|l\.p|n\.v|nv|s\.a|sa|ag|se|holdings?|com|\/[a-z]{2,3}\/?|\/new)\.?$/i
/** Words a company's own brand usually drops ("Uber Technologies" is "Uber"), tried only when the full name found nothing. */
const SEC_GENERIC_TAIL = /[\s,]+(technologies|technology|group|international|industries|enterprises|systems|platforms|worldwide|global|stores|brands|software)$/i

/** "NVIDIA CORP" -> "NVIDIA", "Uber Technologies, Inc" -> "Uber Technologies"; all-capitals names are put in title case. */
export function secDisplayName(title: string): string {
  let name = title.trim()
  for (let i = 0; i < 3 && SEC_LEGAL_SUFFIX.test(name); i += 1) name = name.replace(SEC_LEGAL_SUFFIX, '')
  name = name.replace(/[,&\s]+$/, '').replace(/\s+and$/i, '')
  if (name === name.toUpperCase() && name.length > 4) name = name.toLowerCase().replace(/(^|[\s(&-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())
  return cleanText(name, 80) ?? ''
}

/** Names to look a website up under: the cleaned name, then the same without a generic last word. */
export function secNameVariants(title: string): string[] {
  const name = secDisplayName(title)
  const short = name.replace(SEC_GENERIC_TAIL, '').trim()
  return [...new Set([name, short].filter((n) => n.length >= 2))]
}

/**
 * One candidate per company (a company with several share classes lists once), in the SEC's own order, which is market
 * value, largest first. The SEC publishes no website, so these arrive without a domain and are looked up by name.
 */
export function secCandidates(data: { fields?: string[]; data?: unknown[][] }): SourceCandidate[] {
  const fields = data.fields ?? []
  const col = (name: string) => fields.indexOf(name)
  const [cik, name, exchange] = [col('cik'), col('name'), col('exchange')]
  if (cik < 0 || name < 0 || exchange < 0) throw new Error('SEC ticker list has an unexpected shape')
  const seen = new Set<unknown>()
  const out: SourceCandidate[] = []
  for (const row of data.data ?? []) {
    if (!SEC_EXCHANGES.has(String(row[exchange])) || seen.has(row[cik])) continue
    const title = String(row[name] ?? '')
    if (!title || SEC_NOT_AN_EMPLOYER.test(title)) continue
    const [display, ...aliases] = secNameVariants(title)
    if (!display) continue
    seen.add(row[cik])
    out.push({ name: display, aliases, domain: null, region: 'us', country: 'US', listed: true, from: 'sec' })
  }
  return out
}

/** Companies listed in the US, largest first. They are the biggest employers there are, and many run their own careers site. */
export async function fetchSec(): Promise<SourceCandidate[]> {
  const { data } = await fetchJson<{ fields?: string[]; data?: unknown[][] }>(SEC_TICKERS_URL, { retries: 2, timeoutMs: 30_000, headers: { 'User-Agent': secUserAgent() } })
  return secCandidates(data)
}
