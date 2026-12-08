import 'server-only'
import { convertAmount, getRates } from '@/lib/currency'
import { POPULAR_DOMAINS, logoFor } from '@/lib/live/brands'
import type { RoleFamily } from '@/lib/engine/classify'
import { filterValue, type Location } from '@/lib/locations'
import { createServiceClient } from '@/lib/supabase/service'
import { ROLE_GUIDES, type RoleGuide } from './content'

export interface RecentRole {
  title: string
  company: string
  domain: string
  logo: string
  where: string
  /** Employer's posting date when known, otherwise when Hunt found it. */
  at: string
  atKind: 'posted' | 'found'
}

export interface TopCompany {
  name: string
  domain: string
  logo: string
  openRoles: number
}

export interface Share {
  label: string
  count: number
  percent: number
}

export interface RoleStats {
  openRoles: number
  companies: number
  newThisWeek: number
  /** When Hunt first saw the newest open role in this family (ISO). */
  newestAt: string
  /** Share of roles with a known workplace that are remote, 0 to 100. */
  remotePercent: number | null
  topSkills: { name: string; percent: number; count: number }[]
  topCompanies: TopCompany[]
  /** Top countries for the legend. */
  topCountries: (Share & { code: string })[]
  /** Share of roles (0 to 100) for every country, to shade the map. */
  countryPercents: Record<string, number>
  /** Number of roles for every country. */
  countryCounts: Record<string, number>
  /** Only roles that state a seniority; null when too few to be meaningful. */
  seniority: Share[] | null
  /** Typical posted USD base range; null when too few roles disclose pay. */
  salary: { min: number; max: number; sample: number } | null
  recent: RecentRole[]
}

interface Row {
  company_id: string
  skills: string[]
  workplace: string
  posted_at: string | null
  first_seen_at: string
  seniority: string | null
  countries: string[]
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
}

// posted_at is the employer's listing date; first_seen_at is only when we ingested it.
const WEEK_MS = 7 * 24 * 3600 * 1000
const MIN_SAMPLE = 20
const SENIORITY_ORDER = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'director', 'executive']
const SENIORITY_LABEL: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  executive: 'Executive',
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const countryName = (code: string) => {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]
}

function tally(values: string[], total: number, limit: number): Share[] {
  const m = new Map<string, number>()
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1)
  return [...m.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([label, count]) => ({ label, count, percent: Math.round((count / total) * 100) }))
}

/**
 * Active jobs, optionally narrowed to one role family and/or one place; no filters means every active job.
 * A city is matched through the `job_cities` side table, so that select joins it.
 */
function scopedJobs(db: ReturnType<typeof createServiceClient>, columns: string, family: RoleFamily | null, loc: Location | null) {
  const city = loc?.kind === 'city'
  // The select string is built at run time, which the Postgrest types can't follow, so the rows are typed by the callers.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q: any = db
    .from('jobs')
    .select(city ? `${columns}, job_cities!inner(city)` : columns)
    .eq('status', 'active')
  if (family) q = q.eq('role_family', family)
  if (city) q = q.eq('job_cities.city', filterValue(loc))
  else if (loc?.kind === 'country') q = q.contains('countries', [filterValue(loc)])
  else if (loc?.kind === 'remote') q = q.eq('workplace', 'remote')
  return q
}

/** The part of a multi-location posting to show: on a city page the segment for that city, otherwise the first. */
function placeOf(raw: string | null, loc: Location | null): string {
  const segments = (raw ?? '').split(/\s*[;|]\s*/).map((x) => x.trim()).filter(Boolean)
  const wanted = loc?.kind === 'city' ? loc.name.toLowerCase() : null
  return (wanted && segments.find((x) => x.toLowerCase().includes(wanted))) || segments[0] || ''
}

interface RecentRow {
  title: string
  location_raw: string | null
  countries: string[]
  workplace: string
  posted_at: string | null
  first_seen_at: string
  companies: unknown
}

/**
 * Live numbers for the active jobs in a role family and/or place. Throws if the database is unreachable
 * (so a page being revalidated keeps its last good version); returns null when nothing matches.
 */
export function statsFromCount(openRoles: number): RoleStats {
  return {
    openRoles,
    companies: 0,
    newThisWeek: 0,
    newestAt: new Date().toISOString(),
    remotePercent: null,
    topSkills: [],
    topCompanies: [],
    topCountries: [],
    countryPercents: {},
    countryCounts: {},
    seniority: null,
    salary: null,
    recent: [],
  }
}

export async function computeStats(family: RoleFamily | null, loc: Location | null): Promise<RoleStats | null> {
  const db = createServiceClient()
  const { data, error } = await db.rpc('location_stat_jobs', {
    p_family: family,
    p_city: loc?.kind === 'city' ? filterValue(loc) : null,
    p_country: loc?.kind === 'country' ? filterValue(loc) : null,
    p_remote: loc?.kind === 'remote',
    p_limit: loc?.kind === 'remote' || !loc ? 3000 : 8000,
  })
  if (error) throw error
  const rows = (data ?? []) as Row[]
  if (!rows.length) return null

  const rates = await getRates()
  const now = Date.now()
  const perCompany = new Map<string, number>()
  const skillCounts = new Map<string, number>()
  const countries: string[] = []
  const seniorities: string[] = []
  const usd: { min: number; max: number }[] = []
  let newThisWeek = 0
  let remote = 0
  let known = 0
  let newest = rows[0].first_seen_at
  for (const r of rows) {
    perCompany.set(r.company_id, (perCompany.get(r.company_id) ?? 0) + 1)
    if (r.first_seen_at > newest) newest = r.first_seen_at
    if (r.posted_at && now - new Date(r.posted_at).getTime() < WEEK_MS) newThisWeek++
    if (r.workplace !== 'unknown') {
      known++
      if (r.workplace === 'remote') remote++
    }
    for (const s of r.skills) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1)
    if (r.countries[0]) countries.push(r.countries[0])
    if (r.seniority) seniorities.push(r.seniority)
    // Pay in any currency counts, converted to USD so the median means something across countries.
    if (r.salary_currency && r.salary_min && r.salary_max) {
      const min = convertAmount(r.salary_min, r.salary_currency, 'USD', rates)
      const max = convertAmount(r.salary_max, r.salary_currency, 'USD', rates)
      if (min && max && min >= 20_000 && max <= 1_500_000) usd.push({ min: Math.round(min), max: Math.round(max) })
    }
  }

  const topSkills = [...skillCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, n]) => ({ name, percent: Math.round((n / rows.length) * 100), count: n }))
    .filter((s) => s.percent >= 2)

  const topCountries = tally(countries, countries.length || 1, 5).map((s) => ({ ...s, code: s.label, label: countryName(s.label) }))
  const countryCounts = new Map<string, number>()
  for (const c of countries) countryCounts.set(c, (countryCounts.get(c) ?? 0) + 1)
  const countryCountsObj = Object.fromEntries(countryCounts)
  const countryPercents = Object.fromEntries([...countryCounts].map(([code, n]) => [code, (n / (countries.length || 1)) * 100]))

  const seniority =
    seniorities.length >= MIN_SAMPLE
      ? tally(seniorities, seniorities.length, 8)
          .filter((s) => SENIORITY_LABEL[s.label])
          .sort((a, b) => SENIORITY_ORDER.indexOf(a.label) - SENIORITY_ORDER.indexOf(b.label))
          .map((s) => ({ ...s, label: SENIORITY_LABEL[s.label] }))
      : null

  const salary = usd.length >= MIN_SAMPLE ? { min: median(usd.map((u) => u.min)), max: median(usd.map((u) => u.max)), sample: usd.length } : null

  // Popular = well-known employers first (by fame, not volume), then the biggest remaining hirers.
  const { data: popularRows } = await db.from('companies').select('id, name, domain, logo_url').in('domain', [...POPULAR_DOMAINS])
  const popular = (popularRows ?? [])
    .filter((c) => perCompany.has(c.id))
    .sort((a, b) => POPULAR_DOMAINS.indexOf(a.domain as (typeof POPULAR_DOMAINS)[number]) - POPULAR_DOMAINS.indexOf(b.domain as (typeof POPULAR_DOMAINS)[number]))
    .slice(0, 6)
  const fillIds = [...perCompany.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
    .filter((id) => !popular.some((c) => c.id === id))
    .slice(0, 6 - popular.length)
  const { data: fillRows } = fillIds.length ? await db.from('companies').select('id, name, domain, logo_url').in('id', fillIds) : { data: [] }
  const topCompanies: TopCompany[] = [...popular, ...(fillRows ?? [])].map((c) => ({
    name: c.name,
    domain: c.domain,
    logo: logoFor(c.domain, c.logo_url),
    openRoles: perCompany.get(c.id) ?? 0,
  }))

  const recentResult = await scopedJobs(db, 'title, location_raw, countries, workplace, posted_at, first_seen_at, companies(name, domain, logo_url)', family, loc)
    .order('posted_at', { ascending: false, nullsFirst: false })
    .limit(60)
    .then((r: { data: RecentRow[] | null; error: unknown }) => {
      if (r.error) throw r.error
      return r.data
    })
    .catch((e: unknown) => {
      console.error('location recent roles failed', e)
      return [] as RecentRow[]
    })
  const data = recentResult

  const seen = new Set<string>()
  const recent: RecentRole[] = []
  for (const j of data ?? []) {
    const c = j.companies as { name: string; domain: string; logo_url: string | null } | null
    if (!c || j.title.length > 80 || seen.has(c.domain)) continue
    seen.add(c.domain)
    recent.push({
      title: j.title,
      company: c.name,
      domain: c.domain,
      logo: logoFor(c.domain, c.logo_url),
      where: j.workplace === 'remote' ? 'Remote' : (placeOf(j.location_raw, loc) || (j.countries[0] ? countryName(j.countries[0]) : '')),
      at: j.posted_at ?? j.first_seen_at,
      atKind: j.posted_at ? 'posted' : 'found',
    })
    if (recent.length >= 8) break
  }

  return {
    openRoles: rows.length,
    companies: perCompany.size,
    newThisWeek,
    newestAt: newest,
    remotePercent: known >= MIN_SAMPLE ? Math.round((remote / known) * 100) : null,
    topSkills,
    topCompanies,
    topCountries: countries.length >= MIN_SAMPLE ? topCountries : [],
    countryPercents: countries.length >= MIN_SAMPLE ? countryPercents : {},
    countryCounts: countries.length >= MIN_SAMPLE ? countryCountsObj : {},
    seniority,
    salary,
    recent,
  }
}

/** Live numbers for one role family. Returns null if the database is unreachable so pages still render. */
export async function getRoleStats(guide: RoleGuide): Promise<RoleStats | null> {
  try {
    return await computeStats(guide.family, null)
  } catch {
    return null
  }
}

/** Open-role counts per family for the hub page. A few at a time so the API does not drop the burst. */
export async function getRoleCounts(concurrency = 4): Promise<Record<string, number> | null> {
  try {
    const db = createServiceClient()
    const out: Record<string, number> = {}
    const queue = [...ROLE_GUIDES]
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        for (let g = queue.shift(); g; g = queue.shift()) {
          const { count, error } = await db
            .from('jobs')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'active')
            .eq('role_family', g.family)
          if (error) throw error
          out[g.slug] = count ?? 0
        }
      }),
    )
    return out
  } catch {
    return null
  }
}

export const formatCount = (n: number) => n.toLocaleString('en-US')

export const formatUsd = (n: number) => `$${Math.round(n / 1000)}k`

/** A plain-language summary built from the live numbers, so every role page reads differently. */
export function summarize(guide: RoleGuide, s: RoleStats): string {
  const role = guide.name.toLowerCase()
  const parts = [`${formatCount(s.openRoles)} ${role} roles are open across ${formatCount(s.companies)} companies.`]
  const names = s.topCompanies.slice(0, 3).map((c) => c.name)
  if (names.length === 3) parts.push(`Popular employers hiring include ${names[0]}, ${names[1]} and ${names[2]}.`)
  if (s.topCountries[0]) parts.push(`Most are in ${s.topCountries[0].label} (${s.topCountries[0].percent}%).`)
  if (s.remotePercent !== null) parts.push(`${s.remotePercent}% say remote.`)
  const top = s.seniority && [...s.seniority].sort((a, b) => b.count - a.count)[0]
  if (top) parts.push(`Among roles that state a level, ${top.label.toLowerCase()} is the most common (${top.percent}%).`)
  return parts.join(' ')
}
