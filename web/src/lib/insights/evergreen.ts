import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/db/database.types'
import { ROLE_GUIDES, type RoleGuide } from '@/lib/roles/content'
import { MIN_PAY } from './findings/util'
import type { SnapshotRow } from './types'

/** Days of snapshots needed before a role page says anything about change over time. */
export const MIN_EVERGREEN_DAYS = 56
/** Weeks of history a role page charts. */
const TREND_WEEKS = 12

export interface TrendPoint {
  /** First day (YYYY-MM-DD) of the week the point stands for. */
  day: string
  openRoles: number
  /** Null in weeks with fewer than MIN_PAY stated salaries. */
  pay: number | null
}

export interface RoleTrend {
  slug: string
  guide: RoleGuide
  /** Days between the first and last snapshot used. */
  days: number
  /** Latest value of each metric. */
  latest: { day: string; openRoles: number; companies: number; pay: number | null; payN: number; remoteShare: number | null }
  /** One point per week, oldest first, at most TREND_WEEKS. */
  weekly: TrendPoint[]
  /** Open roles now against the same measure four weeks ago, or null when there is no snapshot that old. */
  openRolesChange: { from: number; to: number; ratio: number } | null
}

export interface DailyRow {
  day: string
  metrics: SnapshotRow['metrics']
}

const DAY_MS = 86_400_000
const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS)

/**
 * Turns a role family's daily snapshots into the figures a role page shows, or null when there is not enough
 * history to say anything about change (fewer than MIN_EVERGREEN_DAYS days between first and last snapshot, or
 * too few snapshots in that span to be a real series).
 */
export function buildRoleTrend(guide: RoleGuide, rows: DailyRow[]): RoleTrend | null {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day))
  if (sorted.length < 2) return null
  const first = sorted[0]
  const last = sorted[sorted.length - 1]
  const days = dayDiff(first.day, last.day)
  if (days < MIN_EVERGREEN_DAYS || sorted.length < MIN_EVERGREEN_DAYS * 0.75) return null
  if (!last.metrics.open_roles) return null

  // Weeks counted back from the latest snapshot; the latest snapshot of each week stands for it.
  const byWeek = new Map<number, DailyRow>()
  for (const r of sorted) byWeek.set(Math.floor(dayDiff(r.day, last.day) / 7), r)
  const weekly = [...byWeek.entries()]
    .filter(([ago]) => ago < TREND_WEEKS)
    .sort((a, b) => b[0] - a[0])
    .map(([, r]) => ({
      day: r.day,
      openRoles: r.metrics.open_roles,
      pay: r.metrics.salary_n >= MIN_PAY ? r.metrics.salary_p50 : null,
    }))

  const m = last.metrics
  const monthAgo = [...sorted].reverse().find((r) => dayDiff(r.day, last.day) >= 28)
  const from = monthAgo?.metrics.open_roles ?? 0
  return {
    slug: guide.slug,
    guide,
    days,
    latest: {
      day: last.day,
      openRoles: m.open_roles,
      companies: m.companies,
      pay: m.salary_n >= MIN_PAY ? m.salary_p50 : null,
      payN: m.salary_n,
      remoteShare: m.open_roles > 0 ? m.remote / m.open_roles : null,
    },
    weekly,
    openRolesChange: monthAgo && from > 0 ? { from, to: m.open_roles, ratio: m.open_roles / from } : null,
  }
}

type Db = SupabaseClient<Database>

/** Snapshots are written for REPORT_COUNTRY only (see insightsSnapshot), so a family's rows are US figures. */
async function loadFamilyRows(db: Db, family: string): Promise<DailyRow[]> {
  const out: DailyRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('insight_daily')
      .select('day, metrics')
      .eq('scope_type', 'family')
      .eq('scope_key', family)
      .order('day')
      .range(from, from + 999)
    if (error) throw new Error(`insight_daily: ${error.message}`)
    for (const r of data ?? []) out.push({ day: r.day, metrics: r.metrics as unknown as SnapshotRow['metrics'] })
    if ((data?.length ?? 0) < 1000) break
  }
  return out
}

/** The trend for one role page, or null when the slug is unknown or there is not enough history yet. */
export async function loadRoleTrend(db: Db, slug: string): Promise<RoleTrend | null> {
  const guide = ROLE_GUIDES.find((g) => g.slug === slug)
  if (!guide) return null
  return buildRoleTrend(guide, await loadFamilyRows(db, guide.family))
}

/** Slugs of the role pages that have enough history to be published. Used by the sitemap. */
export async function availableRoleSlugs(db: Db): Promise<string[]> {
  const { data, error } = await db.from('insight_daily').select('day').eq('scope_type', 'all').eq('scope_key', 'all').order('day').limit(1)
  if (error || !data?.length) return []
  if (dayDiff(data[0].day, new Date().toISOString().slice(0, 10)) < MIN_EVERGREEN_DAYS) return []
  const slugs: string[] = []
  for (const g of ROLE_GUIDES) {
    if (await loadRoleTrend(db, g.slug)) slugs.push(g.slug)
  }
  return slugs
}
