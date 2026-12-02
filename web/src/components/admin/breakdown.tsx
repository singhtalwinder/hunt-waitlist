import { Table, Td } from '@/components/admin/ui'
import type { TallyRow } from '@/lib/analytics/breakdown'

const DEVICE_LABEL: Record<string, string> = { phone: 'Phone', tablet: 'Tablet', desktop: 'Desktop' }

export function prettyMeta(value: string): string {
  return DEVICE_LABEL[value] ?? value
}

export function BreakdownTable({
  title,
  rows,
  empty = 'No session metadata in this range yet. New visits will show here.',
}: {
  title: string
  rows: TallyRow[]
  empty?: string
}) {
  const peak = Math.max(1, ...rows.map((r) => r.n))
  return (
    <div>
      <h2 className="mb-3 text-sm font-semibold text-slate-700">{title}</h2>
      <Table head={['', 'Events', 'People']} empty={empty}>
        {rows.map((row) => (
          <tr key={row.label}>
            <Td>
              <div className="font-medium">{prettyMeta(row.label)}</div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-slate-900" style={{ width: `${Math.round((row.n / peak) * 100)}%` }} />
              </div>
            </Td>
            <Td className="tabular-nums">{row.n}</Td>
            <Td className="tabular-nums text-slate-500">{row.users}</Td>
          </tr>
        ))}
      </Table>
    </div>
  )
}
