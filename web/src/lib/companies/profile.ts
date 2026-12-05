import 'server-only'
import { cache } from 'react'
import { convertAmount, formatRange, getRates, type Rates } from '@/lib/currency'
import { selectAll } from '@/lib/db/paginate'
import { ROLE_FAMILY_LABELS } from '@/lib/candidate/profile'
import { POPULAR_DOMAINS, logoFor } from '@/lib/live/brands'
import { rolePageHref } from '@/lib/roles/content'
import { createServiceClient } from '@/lib/supabase/service'
import { MIN_COMPANY_ROLES, companyPageSlug } from './eligibility'
import { companySlug, domainCandidates } from './slug'

/** A pay range needs this many disclosed ranges behind it, otherwise one odd listing would speak for the company. */
export const MIN_PAY_SAMPLE = 5
/** A level breakdown needs this many roles that state a level (same bar as the role pages). */
export const MIN_LEVEL_SAMPLE = 20

const WEEK_MS = 7 * 24 * 3600 * 1000
const FRESH_ROLES = 6
const MORE_ROLES = 8

// Chart order. Manager is the first step on the management ladder, so it sits beside Senior rather than after
// Staff and Principal (which would read as "more senior"); Director and Executive follow the senior individual levels.
const LEVELS = ['intern', 'junior', 'mid', 'senior', 'manager', 'staff', 'principal', 'director', 'executive'] as const
const LEVEL_LABEL: Record<(typeof LEVELS)[number], string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  manager: 'Manager',
  director: 'Director',
  executive: 'Executive',
}
export const levelLabel = (level: string | null): string | null => (level && level in LEVEL_LABEL ? LEVEL_LABEL[level as (typeof LEVELS)[number]] : null)

const TYPE_LABEL: Record<string, string> = {
  startup: 'Startup',
  scaleup: 'Scale-up',
  enterprise: 'Large company',
  smb: 'Small business',
  agency: 'Agency',
  research: 'Research',
  nonprofit: 'Nonprofit',
}
const OWNERSHIP_LABEL: Record<string, string> = { public: 'Public', private: 'Private', nonprofit: 'Nonprofit', government: 'Government' }
const SIZE_LABEL: Record<string, string> = {
  '1-10': '1 to 10 employees',
  '11-50': '11 to 50 employees',
  '51-200': '51 to 200 employees',
  '201-1000': '201 to 1,000 employees',
  '1001-10000': '1,001 to 10,000 employees',
  '10000+': '10,000+ employees',
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
export const countryName = (code: string): string => {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

export interface CompanyRole {
  title: string
  /** City or country, or "Remote". */
  where: string
  workplace: 'remote' | 'hybrid' | 'onsite' | null
  /** "Senior", "Manager" and so on, when the posting states a level. */
  level: string | null
  /** Posted range as written by the employer, only when it passes the sanity check. */
  pay: string | null
  team: string
  /** Employer's posting date when known, otherwise when Hunt found it. */
  at: string
  atKind: 'posted' | 'found'
}

export interface Bucket {
  label: string
  count: number
  percent: number
}

export interface CompanyProfile {
  name: string
  domain: string
  slug: string
  logo: string
  website: string | null
  /** "Private · Large company · 10,000+ employees", only when the facts are trusted. */
  facts: string[]
  hq: string | null
  openRoles: number
  postedThisWeek: number
  teams: (Bucket & { href: string | null })[]
  countries: number
  /** Roles that state a level, as a share of those that do. Null when too few to mean anything. */
  levels: { items: (Bucket & { short?: string })[]; stated: number } | null
  /** Typical posted pay in USD. Null when too few roles disclose it. */
  pay: { min: number; max: number; sample: number } | null
  remotePercent: number | null
  fresh: CompanyRole[]
  more: CompanyRole[]
  places: { code: string; name: string; count: number }[]
  remoteCount: number
  newestAt: string
  others: { name: string; slug: string; logo: string; openRoles: number }[]
}

interface JobRow {
  title: string
  role_family: string | null
  seniority: string | null
  workplace: string
  location_raw: string | null
  locations: string[]
  countries: string[]
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  posted_at: string | null
  first_seen_at: string
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

/** A posted range in USD, or null when it looks like an hourly rate, a typo or a non-annual figure. */
function usdRange(r: JobRow, rates: Rates): { min: number; max: number } | null {
  if (!r.salary_currency || !r.salary_min || !r.salary_max) return null
  const min = convertAmount(r.salary_min, r.salary_currency, 'USD', rates)
  const max = convertAmount(r.salary_max, r.salary_currency, 'USD', rates)
  if (!min || !max || min < 20_000 || max > 1_500_000 || max < min) return null
  return { min: Math.round(min), max: Math.round(max) }
}

/** Employer-typed locations are messy: "N/A", "SF, SEA, NYC, CHI". Those are replaced by something readable. */
function readablePlace(raw: string | undefined): string | null {
  if (!raw) return null
  if (/^(n\/?a|none|tbd|unknown|-+)$/i.test(raw)) return null
  if (/^[A-Z]{2,5}(\s*,\s*[A-Z]{2,5})+$/.test(raw)) return 'Multiple locations'
  if (raw.length > 40) return null
  return raw
}

function whereOf(r: JobRow): string {
  if (r.workplace === 'remote') return 'Remote'
  const first = readablePlace((r.location_raw ?? '').split(/\s*[;|]\s*/).map((x) => x.trim()).find(Boolean))
  return first || r.locations[0] || (r.countries[0] ? countryName(r.countries[0]) : '')
}

const atOf = (r: JobRow) => r.posted_at ?? r.first_seen_at

function toRole(r: JobRow, rates: Rates): CompanyRole {
  const team = r.role_family && r.role_family in ROLE_FAMILY_LABELS ? ROLE_FAMILY_LABELS[r.role_family as keyof typeof ROLE_FAMILY_LABELS] : 'Other'
  return {
    title: r.title,
    where: whereOf(r),
    workplace: r.workplace === 'unknown' ? null : (r.workplace as CompanyRole['workplace']),
    level: levelLabel(r.seniority),
    pay: usdRange(r, rates) && r.salary_currency ? formatRange(r.salary_min, r.salary_max, r.salary_currency) : null,
    team,
    at: atOf(r),
    atKind: r.posted_at ? 'posted' : 'found',
  }
}

const pct = (n: number, total: number) => Math.round((n / Math.max(1, total)) * 100)

/** The domain a slug stands for, or null. Every candidate is checked against its own slug, so it can't be spoofed. */
async function resolveCompany(slug: string) {
  const candidates = domainCandidates(slug)
  if (!candidates.length) return null
  const db = createServiceClient()
  const { data, error } = await db
    .from('companies')
    .select('id, name, domain, website, logo_url, status, active_job_count, company_type, size_band, founded_year, ownership, hq_country, hq_city, facts_confidence')
    .in('domain', candidates)
    .eq('status', 'active')
  if (error) throw error
  return (data ?? []).filter((c) => companySlug(c.domain) === slug).sort((a, b) => b.active_job_count - a.active_job_count)[0] ?? null
}

/**
 * Everything the company page shows, from the company's active jobs. Returns null when the company is unknown,
 * a recruitment firm, or too small to deserve a page. Throws if the database is unreachable, so a page being
 * revalidated keeps its last good version instead of turning into a cached 404.
 */
export const getCompanyProfile = cache(async (slug: string): Promise<CompanyProfile | null> => {
  const company = await resolveCompany(slug)
  // Same rule the company map and sitemap use, so a page exists exactly where a link to it is shown.
  if (!company || !companyPageSlug(company)) return null

  const db = createServiceClient()
  const rows = await selectAll<JobRow>(
    (from, to) =>
      db
        .from('jobs')
        .select('title, role_family, seniority, workplace, location_raw, locations, countries, salary_min, salary_max, salary_currency, posted_at, first_seen_at')
        .eq('company_id', company.id)
        .eq('status', 'active')
        .order('id')
        .range(from, to),
    20_000,
  )
  if (!rows.length) return null

  const rates = await getRates()
  const now = Date.now()
  const total = rows.length

  const teamCounts = new Map<string, number>()
  const levelCounts = new Map<string, number>()
  const countryCounts = new Map<string, number>()
  const usd: { min: number; max: number }[] = []
  let postedThisWeek = 0
  let remote = 0
  let workplaceKnown = 0
  let newestAt = atOf(rows[0])
  for (const r of rows) {
    const family = r.role_family && r.role_family in ROLE_FAMILY_LABELS ? r.role_family : 'other'
    teamCounts.set(family, (teamCounts.get(family) ?? 0) + 1)
    if (r.seniority && r.seniority in LEVEL_LABEL) levelCounts.set(r.seniority, (levelCounts.get(r.seniority) ?? 0) + 1)
    if (r.countries[0]) countryCounts.set(r.countries[0], (countryCounts.get(r.countries[0]) ?? 0) + 1)
    if (r.posted_at && now - Date.parse(r.posted_at) < WEEK_MS) postedThisWeek++
    if (r.workplace !== 'unknown') {
      workplaceKnown++
      if (r.workplace === 'remote') remote++
    }
    const range = usdRange(r, rates)
    if (range) usd.push(range)
    if (atOf(r) > newestAt) newestAt = atOf(r)
  }

  // "Other" is a catch-all, not a team, so it always sorts last however big it is.
  const teams = [...teamCounts.entries()]
    .sort((a, b) => (a[0] === 'other' ? 1 : b[0] === 'other' ? -1 : b[1] - a[1]))
    .map(([family, count]) => ({
      label: ROLE_FAMILY_LABELS[family as keyof typeof ROLE_FAMILY_LABELS],
      count,
      percent: pct(count, total),
      href: rolePageHref(family),
    }))

  const stated = [...levelCounts.values()].reduce((a, b) => a + b, 0)
  const levels =
    stated >= MIN_LEVEL_SAMPLE
      ? {
          stated,
          items: LEVELS.filter((l) => levelCounts.has(l)).map((l) => ({
            label: LEVEL_LABEL[l],
            count: levelCounts.get(l)!,
            percent: pct(levelCounts.get(l)!, stated),
            short: ({ 'Mid-level': 'Mid', Principal: 'Princ.', Director: 'Dir.', Executive: 'Exec.', Manager: 'Mgr.' } as Record<string, string>)[LEVEL_LABEL[l]],
          })),
        }
      : null

  const pay = usd.length >= MIN_PAY_SAMPLE ? { min: median(usd.map((u) => u.min)), max: median(usd.map((u) => u.max)), sample: usd.length } : null

  const byFresh = [...rows].sort((a, b) => atOf(b).localeCompare(atOf(a)))
  const fresh = byFresh.slice(0, FRESH_ROLES)
  // A second list that shows breadth rather than repeating the newest: the freshest role of each other team.
  const shown = new Set(fresh)
  const seenTeams = new Set(fresh.map((r) => r.role_family))
  const more: JobRow[] = []
  for (const r of byFresh) {
    if (shown.has(r) || seenTeams.has(r.role_family)) continue
    seenTeams.add(r.role_family)
    more.push(r)
    if (more.length >= MORE_ROLES) break
  }

  const places = [...countryCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([code, count]) => ({ code, name: countryName(code), count }))

  // Other well-known employers, as internal links. They only count if they would have a page themselves.
  const { data: peers } = await db
    .from('companies')
    .select('name, domain, logo_url, active_job_count')
    .in('domain', [...POPULAR_DOMAINS])
    .eq('status', 'active')
    .gte('active_job_count', MIN_COMPANY_ROLES)
  const others = (peers ?? [])
    .filter((c) => c.domain !== company.domain && companyPageSlug({ ...c, status: 'active' }))
    .sort((a, b) => POPULAR_DOMAINS.indexOf(a.domain as (typeof POPULAR_DOMAINS)[number]) - POPULAR_DOMAINS.indexOf(b.domain as (typeof POPULAR_DOMAINS)[number]))
    .slice(0, 8)
    .map((c) => ({ name: c.name, slug: companySlug(c.domain), logo: logoFor(c.domain, c.logo_url), openRoles: c.active_job_count }))

  // Company facts come from a model, so they only show when it said it was fairly sure.
  const trusted = company.facts_confidence === 'high' || company.facts_confidence === 'medium'
  const facts = trusted
    ? [
        company.ownership && OWNERSHIP_LABEL[company.ownership],
        company.company_type && TYPE_LABEL[company.company_type],
        company.size_band && SIZE_LABEL[company.size_band],
        company.founded_year ? `Founded ${company.founded_year}` : null,
      ].filter((x): x is string => !!x)
    : []
  const hq = trusted && company.hq_city ? [company.hq_city, company.hq_country && countryName(company.hq_country)].filter(Boolean).join(', ') : null

  return {
    name: company.name.trim(),
    domain: company.domain,
    slug,
    logo: logoFor(company.domain, company.logo_url),
    website: company.website ?? `https://${company.domain}`,
    facts,
    hq,
    openRoles: total,
    postedThisWeek,
    teams,
    countries: countryCounts.size,
    levels,
    pay,
    remotePercent: workplaceKnown >= 10 ? pct(remote, workplaceKnown) : null,
    fresh: fresh.map((r) => toRole(r, rates)),
    more: more.map((r) => toRole(r, rates)),
    places,
    remoteCount: remote,
    newestAt,
    others,
  }
})
