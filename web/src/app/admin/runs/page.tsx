import Link from 'next/link'
import { LiveRefresh } from '@/components/admin/live-refresh'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const STATUSES = ['error', 'suspect_empty', 'sanity_drop', 'success', 'unchanged', 'dry_run']

export default async function RunsPage({ searchParams }: PageProps<'/admin/runs'>) {
  const { status, error_class: errorClass } = (await searchParams) as { status?: string; error_class?: string }
  const db = createServiceClient()
  let query = db
    .from('scrape_runs')
    .select('id, status, method, error_class, error, jobs_found, jobs_new, jobs_missing, duration_ms, started_at, batch_id, companies(id, name)')
    .order('started_at', { ascending: false })
    .limit(200)
  if (status) query = query.eq('status', status)
  if (errorClass) query = query.eq('error_class', errorClass)
  const { data: runs } = await query

  return (
    <>
      <PageHeader
        title="Runs"
        description="The latest 200 scrape runs. Dry runs count jobs found but never save them — those companies stay at 0 jobs until a real scrape."
      >
        <LiveRefresh />
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="/admin/runs" className={`rounded-full px-3 py-1 ${!status ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
          all
        </Link>
        {STATUSES.map((s) => (
          <Link key={s} href={`/admin/runs?status=${s}`} className={`rounded-full px-3 py-1 ${status === s ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
            {s.replace('_', ' ')}
          </Link>
        ))}
      </div>
      <Table head={['When', 'Company', 'Status', 'Method', 'Found', 'New', 'Missing', 'Took', 'Error']} empty="No runs yet.">
        {(runs ?? []).map((r) => {
          const company = r.companies as { id: string; name: string } | null
          return (
            <tr key={r.id}>
              <Td className="whitespace-nowrap text-slate-500">{ago(r.started_at)}</Td>
              <Td>
                {company && (
                  <Link href={`/admin/companies/${company.id}`} className="font-medium hover:underline">
                    {company.name}
                  </Link>
                )}
              </Td>
              <Td>
                <Pill value={r.status} />
              </Td>
              <Td>{r.method}</Td>
              <Td className="tabular-nums">{r.jobs_found}</Td>
              <Td className="tabular-nums">{r.jobs_new || ''}</Td>
              <Td className="tabular-nums">{r.jobs_missing || ''}</Td>
              <Td className="tabular-nums text-slate-500">{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : ''}</Td>
              <Td className="max-w-md">
                {r.error_class && (
                  <Link href={`/admin/runs?error_class=${r.error_class}`}>
                    <Pill value={r.error_class} className="mr-2" />
                  </Link>
                )}
                <span className="text-xs text-slate-500">{r.error?.slice(0, 160)}</span>
              </Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}
