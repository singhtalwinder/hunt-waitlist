import * as Sentry from '@sentry/node'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getRates } from '@/lib/currency'
import type { Database, Json } from '@/lib/db/database.types'
import { selectAll } from '@/lib/db/paginate'
import { isRecruitmentFirm } from '@/lib/live/recruiters'
import type { Period } from './periods'
import type { FrictionStats, PeriodStats, SnapshotRow } from './types'

type Db = SupabaseClient<Database>

/**
 * Staffing and recruitment firms are excluded from every figure: their postings are on behalf of other
 * employers and would distort pay, volume and "who is hiring". The SQL side also drops industry = 'staffing';
 * this covers the ones the name/domain rule catches.
 */
export async function loadExcludedCompanyIds(db: Db): Promise<string[]> {
  const rows = await selectAll<{ id: string; name: string; domain: string | null }>((from, to) =>
    db.from('companies').select('id, name, domain').order('id').range(from, to),
  )
  return rows.filter((c) => isRecruitmentFirm({ name: c.name, domain: c.domain ?? '' })).map((c) => c.id)
}

/** Units per 1 USD, stored on every report so a published salary can be reproduced. */
export async function loadRates(): Promise<Record<string, number>> {
  const rates = await getRates()
  return rates as Record<string, number>
}

export interface StatsArgs {
  from: Date
  to: Date
  rates: Record<string, number>
  exclude: string[]
  /** Only employers with a job first seen before this instant (like-for-like comparisons). */
  cohortBefore?: Date | null
  /** ISO country code; null or omitted for every country. */
  country?: string | null
}

export async function fetchStats(db: Db, a: StatsArgs): Promise<PeriodStats> {
  const { data, error } = await db.rpc('insight_stats', {
    p_from: a.from.toISOString(),
    p_to: a.to.toISOString(),
    p_rates: a.rates,
    p_exclude: a.exclude,
    ...(a.cohortBefore ? { p_cohort_before: a.cohortBefore.toISOString() } : {}),
    ...(a.country ? { p_country: a.country } : {}),
  })
  if (error) throw new Error(`insight_stats: ${error.message}`)
  return data as unknown as PeriodStats
}

export async function fetchFriction(db: Db, p: Period, exclude: string[], now = new Date(), country: string | null = null): Promise<FrictionStats> {
  const { data, error } = await db.rpc('insight_friction', {
    p_from: p.from.toISOString(),
    p_to: p.to.toISOString(),
    p_exclude: exclude,
    p_now: now.toISOString(),
    ...(country ? { p_country: country } : {}),
  })
  if (error) throw new Error(`insight_friction: ${error.message}`)
  return data as unknown as FrictionStats
}

/** Fewest long-listed postings before friction figures are trusted. */
export const MIN_LONG_LISTED = 500

/**
 * Friction figures need the Stage 0 capture (`long_listed`, `job_events`) to have been running. Until then Hunt's
 * 56-day age cap hides the longest-listed roles, so "listed 60+ days" would read near zero for the wrong reason.
 */
export async function frictionCaptureLive(db: Db): Promise<boolean> {
  const { count, error } = await db.from('long_listed').select('id', { count: 'exact', head: true })
  if (error) throw new Error(`long_listed count: ${error.message}`)
  return (count ?? 0) >= MIN_LONG_LISTED
}

export async function fetchSnapshot(db: Db, rates: Record<string, number>, exclude: string[], country: string | null = null): Promise<SnapshotRow[]> {
  const { data, error } = await db.rpc('insight_snapshot', { p_rates: rates, p_exclude: exclude, ...(country ? { p_country: country } : {}) })
  if (error) throw new Error(`insight_snapshot: ${error.message}`)
  return (data ?? []) as unknown as SnapshotRow[]
}

/**
 * Stores today's stock of open roles per scope. The stock on a given day cannot be rebuilt later (jobs close),
 * so this is the only source for "open roles over time" charts. Re-running on the same day overwrites.
 */
export async function writeDailySnapshot(db: Db, day: Date, rows: SnapshotRow[]): Promise<number> {
  const key = day.toISOString().slice(0, 10)
  let written = 0
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map((r) => ({
      day: key,
      scope_type: r.scope_type,
      scope_key: r.scope_key,
      metrics: r.metrics,
    }))
    const { error } = await db.from('insight_daily').upsert(batch, { onConflict: 'day,scope_type,scope_key' })
    if (error) {
      Sentry.captureException(new Error(`insight_daily upsert: ${error.message}`))
      throw new Error(`insight_daily upsert: ${error.message}`)
    }
    written += batch.length
  }
  return written
}

export interface SeriesPoint {
  day: string
  value: number
}

/** A metric from the daily snapshots over a date range, oldest first. */
export async function loadSeries(
  db: Db,
  scopeType: SnapshotRow['scope_type'],
  scopeKey: string,
  metric: keyof SnapshotRow['metrics'],
  from: string,
  to: string,
): Promise<SeriesPoint[]> {
  const rows = await selectAll<{ day: string; metrics: Json }>((a, b) =>
    db
      .from('insight_daily')
      .select('day, metrics')
      .eq('scope_type', scopeType)
      .eq('scope_key', scopeKey)
      .gte('day', from)
      .lt('day', to)
      .order('day')
      .range(a, b),
  )
  return rows.flatMap((r) => {
    const m = r.metrics as Partial<SnapshotRow['metrics']> | null
    const v = m?.[metric]
    return typeof v === 'number' ? [{ day: r.day, value: v }] : []
  })
}
