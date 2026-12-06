import { renderCard } from '@/lib/insights/cards/render'
import { isInsightKind, parsePeriodKey } from '@/lib/insights/periods'
import { getReport } from '@/lib/insights/store'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

/**
 * /og/insights/weekly/2026-W49/cover          1600 x 900, for X
 * /og/insights/weekly/2026-W49/cover?v=og     1200 x 630, for link previews
 * ...?download=1                               sends it as a file
 * Cards are drawn from the stored report, so an image always matches the published numbers.
 */
export async function GET(request: Request, { params }: { params: Promise<{ kind: string; period: string; card: string }> }) {
  const { kind, period, card } = await params
  if (!isInsightKind(kind) || !parsePeriodKey(kind, period)) return new Response('Not found', { status: 404 })

  const report = await getReport(createServiceClient(), kind, period)
  const spec = report?.payload.cards.find((c) => c.id === card)
  if (!report || !spec) return new Response('Not found', { status: 404 })

  const url = new URL(request.url)
  const variant = url.searchParams.get('v') === 'og' ? 'og' : 'x'
  const download = url.searchParams.get('download') ? `hunt-${kind}-${period}-${spec.id}.png` : null
  try {
    return await renderCard(spec, report.payload.frame, { variant, download })
  } catch (error) {
    console.error('insight card failed', kind, period, card, error)
    return new Response('Failed to generate the image', { status: 500 })
  }
}
