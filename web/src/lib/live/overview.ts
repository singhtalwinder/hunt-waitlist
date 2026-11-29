import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { LOGO_DOMAINS, logoFor } from './brands'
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
  /** Up to three recent open role titles, shown on hover. */
  titles: string[]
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

    const [total, companies, postedWeek, roleCounts, logoRows, newest] = await Promise.all([
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('companies').select('id', { count: 'exact', head: true }).gt('active_job_count', 0),
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active').gte('posted_at', since),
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

const MAP_POPULAR = 10
const MAP_NICHE = 20

type Db = ReturnType<typeof createServiceClient>
interface MapRow {
  id: string
  name: string
  domain: string
  logo_url: string | null
  active_job_count: number
}

/**
 * Companies for the landing map: a few recognisable employers mixed with lesser-known ones so it is not only the
 * famous names. Niche picks need a real stored logo (the favicon fallback looks poor at tile size) and are shuffled
 * with a daily seed, so the map stays put through the day and changes tomorrow. Recruitment firms are always dropped.
 * Returned interleaved (niche, niche, popular, ...) so any prefix is still a good mix; small screens show a prefix.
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
    for (let n = 0, p = 0; n < niche.length || p < popular.length; ) {
      for (let k = 0; k < 2 && n < niche.length; k++) chosen.push(niche[n++])
      if (p < popular.length) chosen.push(popular[p++])
    }

    const { data: titleRows, error: titleError } = await db
      .from('jobs')
      .select('company_id, title')
      .in('company_id', chosen.map((c) => c.id))
      .eq('status', 'active')
      .order('posted_at', { ascending: false, nullsFirst: false })
      .limit(800)
    if (titleError) throw titleError
    const titles = new Map<string, string[]>()
    for (const j of titleRows ?? []) {
      const list = titles.get(j.company_id) ?? []
      if (list.length < 3 && j.title.length <= 90 && !list.includes(j.title)) list.push(j.title)
      titles.set(j.company_id, list)
    }

    return chosen.map((c) => ({
      name: c.name.trim(),
      domain: c.domain,
      logo: logoFor(c.domain, c.logo_url),
      openRoles: c.active_job_count,
      titles: titles.get(c.id) ?? [],
    }))
  } catch {
    return []
  }
}

const LATEST_ROLES = 20

/**
 * The genuinely newest open roles across every active company (recruitment firms excluded), one per company so a
 * single big employer cannot fill the list. Ordered by the employer's posting date, or by when Hunt first saw the
 * role when no date is given, which is also what the row shows. Future-dated postings are ignored as bad data.
 */
async function getLatestRoles(db: Db): Promise<LiveRole[]> {
  const now = Date.now()
  // Newest by first_seen_at uses the (status, first_seen_at desc) index. Filtering or sorting
  // on posted_at, or joining companies, times out on the full jobs table.
  const { data: jobRows, error } = await db
    .from('jobs')
    .select('title, locations, countries, workplace, posted_at, first_seen_at, company_id')
    .eq('status', 'active')
    .order('first_seen_at', { ascending: false })
    .limit(600)
  if (error) throw error

  const ids = [...new Set(jobRows.map((j) => j.company_id))]
  const companyRows: { id: string; name: string; domain: string; logo_url: string | null; status: string }[] = []
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error: companyError } = await db
      .from('companies')
      .select('id, name, domain, logo_url, status')
      .in('id', ids.slice(i, i + 100))
    if (companyError) throw companyError
    companyRows.push(...data)
  }
  const byId = new Map(companyRows.filter((c) => c.status === 'active').map((c) => [c.id, c]))

  const rows = jobRows
    .filter((j) => byId.has(j.company_id))
    .map((j) => {
      const at = j.posted_at ?? j.first_seen_at
      return { j, at, ms: Date.parse(at), c: byId.get(j.company_id)! }
    })
    .filter(({ ms }) => Number.isFinite(ms) && ms <= now)
    .sort((a, b) => b.ms - a.ms)

  const seen = new Set<string>()
  const out: LiveRole[] = []
  for (const { j, at, c } of rows) {
    if (j.title.length > 90 || seen.has(c.domain) || isRecruitmentFirm(c)) continue
    seen.add(c.domain)
    out.push({
      title: j.title,
      company: c.name.trim(),
      domain: c.domain,
      logo: logoFor(c.domain, c.logo_url),
      where: j.workplace === 'remote' ? 'Remote' : (j.locations[0] ?? j.countries[0] ?? ''),
      at,
      atKind: j.posted_at ? 'posted' : 'found',
    })
    if (out.length >= LATEST_ROLES) break
  }
  return out
}
