import { tableToCsv } from '@/lib/insights/dataset'
import { isInsightKind, parsePeriodKey } from '@/lib/insights/periods'
import { getPublishedReport } from '@/lib/insights/public'

export const revalidate = 3600

/**
 * /insights/monthly/2026-11/dataset?format=json          every table
 * /insights/monthly/2026-11/dataset?format=csv&table=role_families
 * Only published reports; the figures are frozen, so a download always matches the page.
 */
export async function GET(request: Request, { params }: { params: Promise<{ kind: string; period: string }> }) {
  const { kind, period } = await params
  if (!isInsightKind(kind) || !parsePeriodKey(kind, period)) return new Response('Not found', { status: 404 })
  const row = await getPublishedReport(kind, period)
  const tables = row?.payload.dataset
  if (!row || !tables?.length) return new Response('Not found', { status: 404 })

  const url = new URL(request.url)
  const format = url.searchParams.get('format') === 'csv' ? 'csv' : 'json'
  const name = `hunt-${kind}-${period}`
  const headers = { 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' }

  if (format === 'json') {
    const body = {
      source: 'Hunt (hunt.careers)',
      report: row.payload.title,
      period: { from: row.payload.from, to: row.payload.to },
      country: row.payload.coverage.country,
      tables: Object.fromEntries(tables.map((t) => [t.name, t.rows.map((r) => Object.fromEntries(t.columns.map((c, i) => [c, r[i]])))])),
    }
    return new Response(JSON.stringify(body, null, 1), {
      headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.json"` },
    })
  }
  const table = tables.find((t) => t.name === url.searchParams.get('table'))
  if (!table) return new Response('Unknown table', { status: 404 })
  return new Response(tableToCsv(table), {
    headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${table.name}.csv"` },
  })
}
