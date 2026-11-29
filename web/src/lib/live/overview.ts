import 'server-only'
import { createServiceClient } from '@/lib/supabase/service'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { LOGO_DOMAINS, logoFor } from './brands'

export interface LiveCompany {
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
  /** When Hunt first saw the newest open role (ISO). */
  newestAt: string | null
  roleCounts: { slug: string; name: string; count: number }[]
  logos: LiveCompany[]
  recent: LiveRole[]
}

const DEMO_FAMILIES = ['engineering', 'data', 'ml_ai', 'infrastructure', 'security', 'product', 'design'] as const

/** Live numbers for the landing page. Returns null if the database is unreachable so the page still renders. */
export async function getLiveOverview(): Promise<LiveOverview | null> {
  try {
    const db = createServiceClient()
    const since = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString()

    const [total, companies, postedWeek, roleCounts, logoRows, newest] = await Promise.all([
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active'),
      db.from('companies').select('id', { count: 'exact', head: true }).gt('active_job_count', 0),
      db.from('jobs').select('id', { count: 'exact', head: true }).eq('status', 'active').gte('posted_at', since),
      Promise.all(
        ROLE_GUIDES.map(async (g) => {
          const { count, error } = await db
            .from('jobs')
            .select('id', { count: 'exact', head: true })
            .eq('status', 'active')
            .eq('role_family', g.family)
          if (error) throw error
          return { slug: g.slug, name: g.name, count: count ?? 0 }
        }),
      ),
      db
        .from('companies')
        .select('id, name, domain, logo_url, active_job_count')
        .in('domain', [...LOGO_DOMAINS])
        .gt('active_job_count', 0),
      db.from('jobs').select('first_seen_at').eq('status', 'active').order('first_seen_at', { ascending: false }).limit(1),
    ])
    for (const r of [total, companies, postedWeek, logoRows, newest]) if (r.error) throw r.error
    if (!total.count) return null

    const byDomain = new Map((logoRows.data ?? []).map((c) => [c.domain, c]))
    const logos: LiveCompany[] = LOGO_DOMAINS.flatMap((d) => {
      const c = byDomain.get(d)
      return c ? [{ name: c.name, domain: c.domain, logo: logoFor(c.domain, c.logo_url), openRoles: c.active_job_count }] : []
    }).slice(0, 12)

    // Sample roles from recognisable employers, in the families a typical visitor is looking for.
    const { data: recentRows, error: recentError } = await db
      .from('jobs')
      .select('title, locations, countries, workplace, posted_at, first_seen_at, companies(name, domain, logo_url)')
      .eq('status', 'active')
      .in('company_id', (logoRows.data ?? []).map((c) => c.id))
      .in('role_family', [...DEMO_FAMILIES])
      .order('posted_at', { ascending: false, nullsFirst: false })
      .limit(60)
    if (recentError) throw recentError

    // One role per company, so the sample shows variety.
    const seen = new Set<string>()
    const recent: LiveRole[] = []
    for (const j of recentRows ?? []) {
      const c = j.companies as { name: string; domain: string; logo_url: string | null } | null
      if (!c || j.title.length > 80 || seen.has(c.domain)) continue
      seen.add(c.domain)
      recent.push({
        title: j.title,
        company: c.name,
        domain: c.domain,
        logo: logoFor(c.domain, c.logo_url),
        where: j.workplace === 'remote' ? 'Remote' : (j.locations[0] ?? j.countries[0] ?? ''),
        at: j.posted_at ?? j.first_seen_at,
        atKind: j.posted_at ? 'posted' : 'found',
      })
      if (recent.length >= 6) break
    }

    return {
      totalRoles: total.count,
      companies: companies.count ?? 0,
      postedThisWeek: postedWeek.count ?? 0,
      newestAt: newest.data?.[0]?.first_seen_at ?? null,
      roleCounts: roleCounts.sort((a, b) => b.count - a.count),
      logos,
      recent,
    }
  } catch {
    return null
  }
}
