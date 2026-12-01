import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'
import { reviewCandidate } from '../actions'

export default async function DiscoveryPage({ searchParams }: PageProps<'/admin/discovery'>) {
  const { view } = (await searchParams) as { view?: string }
  const db = createServiceClient()
  const status = view === 'rejected' ? 'rejected' : 'candidate'

  const [{ data: candidates }, { count: unevaluated }, { data: recent }] = await Promise.all([
    db
      .from('companies')
      .select('id, name, domain, website, region, industry, review_reason, discovered_from, evaluated_at, discovered_via_company_id, company_sources(method, ats_slug, confidence)')
      .eq('status', status)
      .not('evaluated_at', 'is', null)
      .order('evaluated_at', { ascending: false })
      .limit(100),
    db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'candidate').is('evaluated_at', null),
    db
      .from('companies')
      .select('id, name, domain, review_reason, evaluated_at')
      .eq('status', 'active')
      .like('review_reason', 'Auto-approved%')
      .order('evaluated_at', { ascending: false })
      .limit(10),
  ])

  return (
    <>
      <PageHeader
        title="Discovery"
        description={`New companies found by following links and directories. ${unevaluated ?? 0} are waiting to be evaluated by the next discovery run.`}
      />
      <div className="mb-4 flex gap-2 text-sm">
        <Link href="/admin/discovery" className={`rounded-full px-3 py-1 ${status === 'candidate' ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
          Needs review
        </Link>
        <Link href="/admin/discovery?view=rejected" className={`rounded-full px-3 py-1 ${status === 'rejected' ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
          Rejected
        </Link>
      </div>

      <Table head={['Company', 'Source', 'Why it needs a look', 'Found via', 'Evaluated', '']} empty="The review queue is empty.">
        {(candidates ?? []).map((c) => {
          const source = (Array.isArray(c.company_sources) ? c.company_sources[0] : c.company_sources) as { method: string; ats_slug: string | null; confidence: number } | null
          return (
            <tr key={c.id}>
              <Td>
                <Link href={`/admin/companies/${c.id}`} className="font-medium hover:underline">
                  {c.name}
                </Link>
                <div className="text-xs text-slate-500">
                  <a href={c.website ?? `https://${c.domain}`} target="_blank" rel="noreferrer" className="hover:underline">
                    {c.domain} ↗
                  </a>{' '}
                  · {c.region}
                  {c.industry ? ` · ${c.industry}` : ''}
                </div>
              </Td>
              <Td className="text-xs">
                {source ? (
                  <>
                    {source.method}
                    {source.ats_slug && `:${source.ats_slug}`}
                    <div className="text-slate-500">{Math.round(source.confidence * 100)}% confidence</div>
                  </>
                ) : (
                  <span className="text-slate-400">none</span>
                )}
              </Td>
              <Td className="max-w-sm text-xs text-slate-600">{c.review_reason}</Td>
              <Td>
                <Pill value={c.discovered_from} />
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c.evaluated_at)}</Td>
              <Td>
                <div className="flex gap-1">
                  <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'approve' }} label="Approve" variant="default" />
                  {status === 'candidate' && <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />}
                </div>
              </Td>
            </tr>
          )
        })}
      </Table>

      {!!recent?.length && (
        <>
          <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Recently auto-approved</h2>
          <Table head={['Company', 'Reason', 'When']}>
            {recent.map((c) => (
              <tr key={c.id}>
                <Td>
                  <Link href={`/admin/companies/${c.id}`} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                </Td>
                <Td className="text-xs text-slate-600">{c.review_reason}</Td>
                <Td className="whitespace-nowrap text-slate-500">{ago(c.evaluated_at)}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  )
}
