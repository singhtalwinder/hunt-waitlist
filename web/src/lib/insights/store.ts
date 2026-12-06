import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/db/database.types'
import type { InsightKind } from './periods'
import type { ReportPayload, ReportRow, ReportStatus } from './report-types'

type Db = SupabaseClient<Database>

const COLUMNS = 'id, kind, period_key, status, payload, finding_ids, rates_used, created_at, updated_at, published_at'

function toRow(r: Database['public']['Tables']['insight_reports']['Row']): ReportRow {
  return {
    id: r.id,
    kind: r.kind as InsightKind,
    period_key: r.period_key,
    status: r.status as ReportStatus,
    payload: r.payload as unknown as ReportPayload,
    finding_ids: r.finding_ids,
    rates_used: (r.rates_used ?? {}) as Record<string, number>,
    created_at: r.created_at,
    updated_at: r.updated_at,
    published_at: r.published_at,
  }
}

export async function getReport(db: Db, kind: InsightKind, key: string): Promise<ReportRow | null> {
  const { data, error } = await db.from('insight_reports').select(COLUMNS).eq('kind', kind).eq('period_key', key).maybeSingle()
  if (error) throw new Error(`insight_reports read: ${error.message}`)
  return data ? toRow(data) : null
}

export async function getReportById(db: Db, id: string): Promise<ReportRow | null> {
  const { data, error } = await db.from('insight_reports').select(COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(`insight_reports read: ${error.message}`)
  return data ? toRow(data) : null
}

export interface ListOptions {
  kind?: InsightKind
  status?: ReportStatus
  limit?: number
}

export async function listReports(db: Db, o: ListOptions = {}): Promise<ReportRow[]> {
  let q = db.from('insight_reports').select(COLUMNS).order('period_key', { ascending: false }).limit(o.limit ?? 200)
  if (o.kind) q = q.eq('kind', o.kind)
  if (o.status) q = q.eq('status', o.status)
  const { data, error } = await q
  if (error) throw new Error(`insight_reports list: ${error.message}`)
  return (data ?? []).map(toRow)
}

export interface SaveResult {
  row: ReportRow
  /** False when a report already existed and was kept (no `overwrite`). */
  created: boolean
}

/**
 * Stores a report. A published report is never replaced, and a draft is only replaced when `overwrite` is set
 * (an admin regenerating it), so a retried task cannot change numbers somebody has already seen.
 */
export async function saveReport(
  db: Db,
  payload: ReportPayload,
  rates: Record<string, number>,
  opts: { overwrite?: boolean } = {},
): Promise<SaveResult> {
  const existing = await getReport(db, payload.kind, payload.key)
  if (existing && (existing.status === 'published' || !opts.overwrite)) return { row: existing, created: false }

  const values = {
    kind: payload.kind,
    period_key: payload.key,
    payload: payload as unknown as Json,
    finding_ids: payload.findings.map((f) => f.id),
    rates_used: rates as unknown as Json,
    updated_at: new Date().toISOString(),
  }
  const { data, error } = existing
    ? await db.from('insight_reports').update(values).eq('id', existing.id).select(COLUMNS).single()
    : await db.from('insight_reports').insert({ ...values, status: 'draft' }).select(COLUMNS).single()
  if (error) {
    // Two runs raced: the other one won, so read it back.
    const again = await getReport(db, payload.kind, payload.key)
    if (again) return { row: again, created: false }
    throw new Error(`insight_reports save: ${error.message}`)
  }
  return { row: toRow(data), created: !existing }
}

export async function setStatus(db: Db, id: string, status: ReportStatus): Promise<void> {
  const { error } = await db
    .from('insight_reports')
    .update({ status, published_at: status === 'published' ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(`insight_reports status: ${error.message}`)
}

/** Finding id → how many reports ago it appeared (1 = the latest earlier report), across the last `n` reports of a kind. */
export async function recentFindings(db: Db, kind: InsightKind, beforeKey: string, n = 10): Promise<Map<string, number>> {
  const { data, error } = await db
    .from('insight_reports')
    .select('period_key, finding_ids')
    .eq('kind', kind)
    .lt('period_key', beforeKey)
    .order('period_key', { ascending: false })
    .limit(n)
  if (error) throw new Error(`insight_reports recent: ${error.message}`)
  const out = new Map<string, number>()
  ;(data ?? []).forEach((r, i) => {
    for (const id of r.finding_ids) if (!out.has(id)) out.set(id, i + 1)
  })
  return out
}
