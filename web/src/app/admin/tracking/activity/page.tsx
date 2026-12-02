import { ago, Table, Td } from '@/components/admin/ui'
import { prettyMeta } from '@/components/admin/breakdown'
import { EVENT_LABELS, eventDetail, type ProductEventName } from '@/lib/analytics/events'
import { loadTrackedEvents } from '@/lib/analytics/load'
import { parseRange, rangeSince } from '@/lib/analytics/range'
import { countryLabel } from '@/lib/candidate/countries'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

function metaLine(props: Record<string, unknown>): string {
  const device = typeof props.device === 'string' ? prettyMeta(props.device) : null
  const os = typeof props.os === 'string' ? props.os : null
  const browser = typeof props.browser === 'string' ? props.browser : null
  const country = typeof props.country === 'string' ? countryLabel(props.country) ?? props.country : null
  const city = typeof props.city === 'string' ? props.city : null
  return [device, os, browser, [city, country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
}

export default async function TrackingActivityPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range)
  const events = (await loadTrackedEvents(createServiceClient(), rangeSince(range), 80)).slice(0, 80)

  return (
    <Table head={['Event', 'Person', 'Detail', 'Device / place', 'When']} empty="No events recorded yet.">
      {events.map((row) => {
        const name = row.name as ProductEventName
        return (
          <tr key={row.id}>
            <Td className="font-medium">{EVENT_LABELS[name] ?? row.name}</Td>
            <Td>
              <div className="font-medium">{row.profiles?.full_name || '—'}</div>
              <div className="text-xs text-slate-500">{row.profiles?.email}</div>
            </Td>
            <Td className="text-slate-600">{eventDetail(name, row.properties)}</Td>
            <Td className="text-xs text-slate-500">{metaLine(row.properties) || '—'}</Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(row.created_at)}</Td>
          </tr>
        )
      })}
    </Table>
  )
}
