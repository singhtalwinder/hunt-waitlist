import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { LOGO_DOMAINS, logoFor } from './brands'
import {
  LATEST_MAX_PAGES,
  LATEST_PAGE,
  LATEST_ROLES,
  excludeCompanies,
  takeLatestRoles,
  type LatestCompany,
} from './latest-roles'
import { isRecruitmentFirm } from './recruiters'
import { seededRandom, shuffled } from './treemap'

export interface LiveCompany {
  name: string
  domain: string
  logo: string
  openRoles: number
}

/** A company tile on the landing "jobs from company pages" map. */
export interface MapCompany {
  name: string
  domain: string
  logo: string
  openRoles: number
}

export interface LiveRole {
  title: string
  company: string
  domain: string
  logo: string
  where: string
  /** Employer's posting date when known, otherwise when Hunt found it. */
  at: string
  atKind: 'posted' | 'found'
}

export interface LiveOverview {
  totalRoles: number
  companies: number
  /** Roles whose employer posting date is within the last 7 days. */
  postedThisWeek: number
  /** Open roles whose employer posting date is within the last 24 hours, or null if that count was unavailable. */
  postedToday: number | null
  /** When Hunt first saw the newest open role (ISO). */
  newestAt: string | null
  roleCounts: { slug: string; name: string; count: number }[]
  logos: LiveCompany[]
  /** Well-known and lesser-known employers, never recruitment firms, in priority order (see `getCompanyMap`). */
  companyMap: MapCompany[]
  recent: LiveRole[]
}

/**
 * Open roles per guide. These are exact counts over the whole jobs table, so run a few at a time (a burst of a dozen
 * at once makes the API drop requests) and skip any that fail instead of losing the whole section.
 */
async function roleFamilyCounts(db: Db, concurrency = 3) {
  const out: { slug: string; name: string; count: number }[] = []
  const queue = [...ROLE_GUIDES]
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (let g = queue.shift(); g; g = queue.shift()) {
        const { count, error } = await db
          .from('jobs')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'active')
          .eq('role_family', g.family)
        if (error) console.error('role count failed', g.slug, error.message)
        else out.push({ slug: g.slug, name: g.name, count: count ?? 0 })
      }
    }),
  )
  return out
}

/** Live numbers for the landing page. Returns null if the database is unreachable so the page still renders. */
export async function getLiveOverview(): Promise<LiveOverview | null> {
  try {
    const db = createServiceClient()
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()

    const [total, companies, postedWeek, addedDay, roleCounts, logoRows, newest] = await Promise.all([
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('companies').select('id', { count: 'exact', head: true }).gt('active_job_count', 0),
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active').gte('posted_at', since),
      db
        .from('jobs')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'active')
        .gte('posted_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString()),
      roleFamilyCounts(db),
      db
        .from('companies')
        .select('id, name, domain, logo_url, active_job_count')
        .in('domain', [...LOGO_DOMAINS])
        .gt('active_job_count', 0),
      db.from('jobs').select('first_seen_at').eq('status', 'active').order('first_seen_at', { ascending: false }).limit(1),
    ])
    for (const r of [total, companies, logoRows]) if (r.error) throw r.error
    if (!total.count) return null

    const byDomain = new Map((logoRows.data ?? []).map((c) => [c.domain, c]))
    const logos: LiveCompany[] = LOGO_DOMAINS.flatMap((d) => {
      const c = byDomain.get(d)
      return c && !isRecruitmentFirm(c) ? [{ name: c.name, domain: c.domain, logo: logoFor(c.domain, c.logo_url), openRoles: c.active_job_count }] : []
    }).slice(0, 12)

    // A slow or failed lookup here should not take the whole live strip down.
    const recent = await getLatestRoles(db).catch((e) => {
      console.error('getLatestRoles failed', e)
      return [] as LiveRole[]
    })

    return {
      totalRoles: total.count,
      companies: companies.count ?? 0,
      postedThisWeek: postedWeek.error ? 0 : (postedWeek.count ?? 0),
      postedToday: addedDay.error ? null : (addedDay.count ?? 0),
      newestAt: newest.error ? null : (newest.data?.[0]?.first_seen_at ?? null),
      roleCounts: roleCounts.sort((a, b) => b.count - a.count),
      logos,
      companyMap: await getCompanyMap(db, (logoRows.data ?? []).filter((c) => !isRecruitmentFirm(c))),
      recent,
    }
  } catch (e) {
    console.error('getLiveOverview failed', e)
    return null
  }
}

const MAP_POPULAR = 15
const MAP_NICHE = 15

type Db = ReturnType<typeof createServiceClient>
interface MapRow {
  id: string
  name: string
  domain: string
  logo_url: string | null
  active_job_count: number
}

/**
 * Companies for the landing map: an even mix of recognisable employers and lesser-known ones. Niche picks need a real stored logo (the favicon fallback looks poor at tile size) and are shuffled
 * with a daily seed, so the map stays put through the day and changes tomorrow. Recruitment firms are always dropped.
 * Returned interleaved one for one (popular, niche, ...) so any prefix is still a good mix; small screens show a prefix.
 */
async function getCompanyMap(db: Db, popularRows: MapRow[]): Promise<MapCompany[]> {
  try {
    const pool: MapRow[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db
        .from('companies')
        .select('id, name, domain, logo_url, active_job_count')
        .eq('status', 'active')
        .eq('is_tech', true)
        .not('logo_url', 'is', null)
        .gte('active_job_count', 2)
        .order('id')
        .range(from, from + 999)
      if (error) throw error
      pool.push(...data)
      if (data.length < 1000) break
    }

    const random = seededRandom(Math.floor(Date.now() / 864e5))
    const famous = new Set<string>(LOGO_DOMAINS)
    const popular = shuffled(popularRows, random).slice(0, MAP_POPULAR)
    const niche = shuffled(
      pool.filter((c) => !famous.has(c.domain) && !isRecruitmentFirm(c) && /^https?:\/\//.test(c.logo_url ?? '')),
      random,
    ).slice(0, MAP_NICHE)

    const chosen: MapRow[] = []
    for (let i = 0; i < Math.max(niche.length, popular.length); i++) {
      if (i < popular.length) chosen.push(popular[i])
      if (i < niche.length) chosen.push(niche[i])
    }

    return chosen.map((c) => ({
      name: c.name.trim(),
      domain: c.domain,
      logo: logoFor(c.domain, c.logo_url),
      openRoles: c.active_job_count,
    }))
  } catch {
    return []
  }
}

/**
 * The genuinely newest open roles across every active company (recruitment firms excluded), one per company so a
 * single big employer cannot fill the list. Ordered by the employer's posting date, or by when Hunt first saw the
 * role when no date is given, which is also what the row shows. Future-dated postings are ignored as bad data.
 *
 * Newest-by-first_seen_at uses the (status, first_seen_at desc) index. PostgREST caps a response at 1,000 rows, and
 * one large scrape can fill that window with a single employer, so each later page excludes company ids already
 * considered. Postings older than two weeks are skipped so a newly ingested employer cannot park a stale role in a
 * "freshly posted" list. Filtering or sorting on posted_at, or joining companies, times out on the full jobs table.
 */
async function getLatestRoles(db: Db): Promise<LiveRole[]> {
  const now = Date.now()
  const seen = new Set<string>()
  const skip = new Set<string>()
  const out: LiveRole[] = []
  const byId = new Map<string, LatestCompany>()

  for (let page = 0; page < LATEST_MAX_PAGES && out.length < LATEST_ROLES; page++) {
    let q = db
      .from('jobs')
      .select('title, locations, countries, workplace, posted_at, first_seen_at, company_id')
      .eq('status', 'active')
      .order('first_seen_at', { ascending: false })
    if (skip.size) q = q.not('company_id', 'in', excludeCompanies(skip))
    const { data: jobRows, error } = await q.range(0, LATEST_PAGE - 1)
    if (error) throw error
    if (!jobRows?.length) break

    const missing = [...new Set(jobRows.map((j) => j.company_id).filter((id) => !byId.has(id)))]
    for (let i = 0; i < missing.length; i += 100) {
      const { data, error: companyError } = await db
        .from('companies')
        .select('id, name, domain, logo_url, status')
        .in('id', missing.slice(i, i + 100))
      if (companyError) throw companyError
      for (const c of data ?? []) {
        if (c.status === 'active') byId.set(c.id, c)
      }
    }

    out.push(...takeLatestRoles(jobRows, byId, now, LATEST_ROLES - out.length, seen))
    for (const j of jobRows) skip.add(j.company_id)
    if (jobRows.length < LATEST_PAGE) break
  }

  if (out.length < LATEST_ROLES) console.error('getLatestRoles short', out.length)
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
}
