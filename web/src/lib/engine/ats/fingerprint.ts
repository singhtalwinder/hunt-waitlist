import type { AtsMethod, Recipe } from '../types'
import { parseOracleUrl } from './oracle'
import { parseSuccessFactorsUrl } from './successfactors'
import { parseWorkdayUrl } from './workday'

export interface AtsFingerprint {
  method: AtsMethod
  slug: string
  config?: Record<string, unknown>
  url: string
}

const IGNORED_SLUGS = new Set(['embed', 'jobs', 'job', 'api', 'v1', 'boards', 'widget', 'j', 'o', 'careers', 'search'])

const PATTERNS: { method: AtsMethod; re: RegExp; config?: (m: RegExpMatchArray) => Record<string, unknown> }[] = [
  { method: 'greenhouse', re: /https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/embed\/job_board(?:\/js)?\?for=([a-z0-9_-]+)/i },
  { method: 'greenhouse', re: /https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/([a-z0-9_-]+)/i },
  { method: 'greenhouse', re: /https?:\/\/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/i },
  { method: 'lever', re: /https?:\/\/jobs\.eu\.lever\.co\/([a-z0-9_.-]+)/i, config: () => ({ region: 'eu' }) },
  { method: 'lever', re: /https?:\/\/jobs\.lever\.co\/([a-z0-9_.-]+)/i },
  { method: 'lever', re: /https?:\/\/api\.lever\.co\/v0\/postings\/([a-z0-9_.-]+)/i },
  { method: 'ashby', re: /https?:\/\/jobs\.ashbyhq\.com\/([a-z0-9_.%-]+)/i },
  { method: 'ashby', re: /https?:\/\/api\.ashbyhq\.com\/posting-api\/job-board\/([a-z0-9_.%-]+)/i },
  { method: 'workable', re: /https?:\/\/apply\.workable\.com\/([a-z0-9_-]+)/i },
  { method: 'workable', re: /https?:\/\/([a-z0-9-]+)\.workable\.com/i },
  { method: 'smartrecruiters', re: /https?:\/\/(?:careers|jobs)\.smartrecruiters\.com\/([a-z0-9_-]+)/i },
  { method: 'recruitee', re: /https?:\/\/([a-z0-9-]+)\.recruitee\.com/i },
  { method: 'icims', re: /https?:\/\/([a-z0-9-]+)\.icims\.com/i },
  { method: 'personio', re: /https?:\/\/([a-z0-9-]+)\.jobs\.personio\.(?:de|com)/i },
  { method: 'teamtailor', re: /https?:\/\/([a-z0-9-]+)\.teamtailor\.com/i },
  { method: 'breezy', re: /https?:\/\/([a-z0-9-]+)\.breezy\.hr/i },
  { method: 'pinpoint', re: /https?:\/\/([a-z0-9-]+)\.pinpointhq\.com/i },
  { method: 'bamboohr', re: /https?:\/\/([a-z0-9-]+)\.bamboohr\.com/i },
  { method: 'gem', re: /https?:\/\/jobs\.gem\.com\/([a-z0-9_-]+)/i },
  { method: 'gem', re: /https?:\/\/api\.gem\.com\/job_board\/v0\/([a-z0-9_-]+)/i },
  // Rippling prefixes some boards with a locale (`/en-GB/{slug}/jobs`).
  { method: 'rippling', re: /https?:\/\/ats\.rippling\.com\/(?:[a-z]{2}-[a-z]{2}\/)?([a-z0-9_-]+)/i },
  { method: 'hibob', re: /https?:\/\/([a-z0-9-]+)\.careers\.hibob\.com/i },
  { method: 'jazzhr', re: /https?:\/\/([a-z0-9-]+)\.applytojob\.com/i },
  { method: 'jobvite', re: /https?:\/\/jobs\.jobvite\.com\/(?:careers\/)?([a-z0-9_-]+)/i },
  { method: 'zohorecruit', re: /https?:\/\/([a-z0-9-]+)\.zohorecruit\.(com\.au|com\.cn|com|eu|in|jp|sa|ca)\b/i, config: (m) => ({ tld: m[2].toLowerCase() }) },
  { method: 'keka', re: /https?:\/\/([a-z0-9-]+)\.keka\.com/i },
  // The company is the GUID in `/recruiting/jobs/All/{guid}`; per-job links (`/Details/{number}`) never match.
  { method: 'paylocity', re: /https?:\/\/recruiting\.paylocity\.com\/recruiting\/jobs\/all\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i },
  // Company pages only (`/companies/{slug}`); `/projects/{id}`, `/users/…` and the rest of the host never match.
  { method: 'wantedly', re: /https?:\/\/(?:www|sg)\.wantedly\.com\/companies\/([a-z0-9_-]+)/i },
  // `/company/{numeric id}` and `/company/{id}/job/{id}`; the slug is the numeric company id.
  { method: 'green', re: /https?:\/\/(?:www\.)?green-japan\.com\/company\/(\d+)(?![\w-])/i },
  // Only links that say "jobs": a startup's "Backed by Y Combinator" badge links to its profile (`/companies/{slug}`), and
  // a page that mentions another YC company must not be taken for that company's board.
  { method: 'yc', re: /https?:\/\/(?:www\.)?ycombinator\.com\/companies\/([a-z0-9_-]+)\/jobs/i },
  { method: 'yc', re: /https?:\/\/(?:www\.)?workatastartup\.com\/companies\/([a-z0-9_-]+)/i },
]

/** Vendor subdomains that are the vendor's own site, assets or tooling, never a customer's board. */
const VENDOR_SUBDOMAINS: Partial<Record<AtsMethod, Set<string>>> = {
  icims: new Set(['www', 'cdn01', 'cdn02', 'cdn03', 'images', 'content', 'login', 'app', 'status', 'community', 'help', 'static', 'attachments', 'api']),
  teamtailor: new Set(['www', 'app', 'api', 'support', 'docs', 'career', 'status']),
  breezy: new Set(['www', 'app', 'api', 'support', 'status']),
  pinpoint: new Set(['www', 'app', 'api', 'support', 'status', 'help']),
  bamboohr: new Set(['www', 'app', 'api', 'documentation', 'status', 'support', 'help', 'marketplace']),
  personio: new Set(['www', 'app', 'api']),
  hibob: new Set(['www', 'app', 'api', 'careers', 'support', 'status']),
  jazzhr: new Set(['www', 'app', 'api', 'support', 'status', 'help']),
  zohorecruit: new Set(['www', 'app', 'api', 'recruit', 'careers', 'accounts', 'help', 'support']),
  keka: new Set(['www', 'app', 'api', 'careers', 'cdn', 'help', 'support', 'status', 'login', 'blog', 'community']),
  // Directory pages under `/companies/`, not companies.
  yc: new Set(['industry', 'location', 'founders', 'hiring', 'top', 'batch', 'launches', 'jobs']),
}

// Stops at "&" and "\\" so a link inside HTML-escaped JSON (&quot;) doesn't swallow the rest of the blob.
const WORKDAY_RE = /https?:\/\/[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[^\s"'<>&\\]+/gi
const ORACLE_RE = /https?:\/\/[a-z0-9.-]+\.oraclecloud\.com\/hcmUI\/CandidateExperience\/[a-zA-Z-]+\/sites\/[A-Za-z0-9_]+/gi
// SAP SuccessFactors Career Site Builder runs on the employer's own domain, so it is told by its paths: the category
// list `/go/{Category}/{id}/` and job pages `/job/{Title}/{numeric id}/`. A job link says where the site is, not which
// list page to read, so the search page stands in for it; either way the board only counts once it has been read.
const SUCCESSFACTORS_LIST_RE = /https?:\/\/[a-z0-9.-]+\/go\/[^/\s"'<>?#\\&]+\/\d+\/?/gi
const SUCCESSFACTORS_JOB_RE = /https?:\/\/[a-z0-9.-]+\/job\/[^/\s"'<>\\&]+\/\d{5,}\/?/gi

/** Finds every ATS reference in a blob of HTML or a URL list. Most specific match first. */
export function findAtsFingerprints(text: string): AtsFingerprint[] {
  const found = new Map<string, AtsFingerprint>()
  for (const { method, re, config } of PATTERNS) {
    const global = new RegExp(re.source, 'gi')
    for (const m of text.matchAll(global)) {
      const slug = decodeURIComponent(m[1] ?? '').replace(/[.]$/, '')
      if (!slug || IGNORED_SLUGS.has(slug.toLowerCase()) || slug.toLowerCase() === 'www') continue
      if (method === 'workable' && ['apply', 'www', 'resources', 'help'].includes(slug.toLowerCase())) continue
      if (VENDOR_SUBDOMAINS[method]?.has(slug.toLowerCase())) continue
      const key = `${method}:${slug.toLowerCase()}`
      if (!found.has(key)) found.set(key, { method, slug, url: m[0], config: config?.(m) })
    }
  }
  for (const m of text.matchAll(WORKDAY_RE)) {
    const cfg = parseWorkdayUrl(m[0])
    if (!cfg) continue
    const key = `workday:${cfg.host}/${cfg.site}`
    if (!found.has(key)) {
      found.set(key, { method: 'workday', slug: cfg.tenant, url: m[0], config: { ...cfg } })
    }
  }
  for (const m of text.matchAll(ORACLE_RE)) {
    const cfg = parseOracleUrl(m[0])
    if (!cfg) continue
    const key = `oracle:${cfg.host}/${cfg.site}`
    if (!found.has(key)) found.set(key, { method: 'oracle', slug: cfg.site, url: m[0], config: { ...cfg } })
  }
  const addSuccessFactors = (url: string, listPath?: string) => {
    const cfg = parseSuccessFactorsUrl(listPath ? `${new URL(url).origin}${listPath}` : url)
    if (!cfg) return
    const host = new URL(cfg.origin).hostname
    const key = `successfactors:${host}`
    if (!found.has(key)) found.set(key, { method: 'successfactors', slug: host, url: `${cfg.origin}${cfg.listPath}`, config: { ...cfg } })
  }
  // List pages first: a job link only adds a site whose list page was not named.
  for (const m of text.matchAll(SUCCESSFACTORS_LIST_RE)) addSuccessFactors(m[0])
  for (const m of text.matchAll(SUCCESSFACTORS_JOB_RE)) addSuccessFactors(m[0], '/search/')
  return [...found.values()]
}

/** The recipe that scrapes the board a fingerprint points at. */
export function recipeFromFingerprint(fp: AtsFingerprint): Recipe {
  return fp.method === 'workday' || fp.method === 'oracle' || fp.method === 'successfactors'
    ? { method: fp.method, atsSlug: fp.slug, url: fp.url, config: fp.config ?? {} }
    : { method: fp.method, atsSlug: fp.slug, config: fp.config ?? {} }
}
