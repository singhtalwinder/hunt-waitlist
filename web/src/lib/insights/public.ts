import { cache } from 'react'
import type { InsightKind } from './periods'
import type { ReportRow } from './report-types'
import { getReport } from './store'
import { createServiceClient } from '@/lib/supabase/service'

/** Published reports only. Drafts are never served on public routes. */
export const getPublishedReport = cache(async (kind: InsightKind, key: string): Promise<ReportRow | null> => {
  const row = await getReport(createServiceClient(), kind, key)
  return row && row.status === 'published' ? row : null
})

export interface ReportSummary {
  kind: InsightKind
  key: string
  title: string
  tldr: string
  label: string
  country: string | null
  publishedAt: string
  roles: number
}

/** One line per published report, newest period first, without loading each report's cards and tables. */
export async function listPublishedSummaries(limit = 200): Promise<ReportSummary[]> {
  const { data, error } = await createServiceClient()
    .from('insight_reports')
    .select('kind, period_key, published_at, title:payload->>title, tldr:payload->>tldr, label:payload->>label, coverage:payload->coverage')
    .eq('status', 'published')
    .neq('kind', 'daily')
    .order('period_key', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`insight_reports summaries: ${error.message}`)
  return (data ?? []).map((r) => {
    const row = r as unknown as { kind: string; period_key: string; published_at: string | null; title: string; tldr: string; label: string; coverage: { roles?: number; country?: string | null } | null }
    return {
      kind: row.kind as InsightKind,
      key: row.period_key,
      title: row.title,
      tldr: row.tldr,
      label: row.label,
      country: row.coverage?.country ?? null,
      publishedAt: row.published_at ?? '',
      roles: row.coverage?.roles ?? 0,
    }
  })
}
