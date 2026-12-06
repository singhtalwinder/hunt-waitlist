import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { INSIGHT_KINDS } from '@/lib/insights/periods'
import { int } from '@/lib/insights/format'
import { listReports } from '@/lib/insights/store'
import { createServiceClient } from '@/lib/supabase/service'
import { generateInsight } from './actions'

export const dynamic = 'force-dynamic'

export default async function InsightsAdminPage() {
  const reports = await listReports(createServiceClient(), { limit: 200 })
  return (
    <>
      <PageHeader title="Insights" description="Reports built from Hunt's job data (US roles). Review, publish to /insights, and post to X by hand from the emailed draft." />

      <div className="mb-6 rounded-lg border border-slate-200 bg-white p-4">
        <p className="mb-3 text-sm font-medium text-slate-800">Build a report</p>
        <ActionForm action={generateInsight} label="Build" variant="default">
          <select name="kind" className="rounded-md border border-slate-200 px-2 py-1.5 text-sm" defaultValue="weekly">
            {INSIGHT_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <input name="key" placeholder="period, e.g. 2026-W49 (blank = latest complete)" className="w-72 rounded-md border border-slate-200 px-2 py-1.5 text-sm" />
          <label className="flex items-center gap-1.5 text-sm text-slate-600">
            <input type="checkbox" name="overwrite" value="true" /> replace an unpublished draft
          </label>
        </ActionForm>
      </div>

      <Table head={['Report', 'Status', 'Roles', 'Findings', 'Built', 'Published']} empty="No reports yet. The weekly report builds on Monday; or build one above.">
        {reports.map((r) => (
          <tr key={r.id}>
            <Td className="font-medium">
              <Link href={`/admin/insights/${r.kind}/${r.period_key}`} className="hover:underline">
                {r.kind} · {r.period_key}
              </Link>
            </Td>
            <Td>
              <Pill value={r.status} />
            </Td>
            <Td>{int(r.payload.coverage.roles)}</Td>
            <Td>{r.payload.findings.length}</Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(r.updated_at)}</Td>
            <Td className="whitespace-nowrap text-slate-500">{r.published_at ? ago(r.published_at) : ''}</Td>
          </tr>
        ))}
      </Table>
    </>
  )
}
