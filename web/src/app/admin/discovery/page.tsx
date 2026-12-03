import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'
import { reviewCandidate } from '../actions'

const PAGE_SIZE = 50
const SOURCES = ['a16z', 'yc', 'seed', 'industry_seeds', 'wikidata', 'hn_hiring', 'simplify', 'remote_in_tech', 'common_crawl', 'outbound_link', 'ats_probe', 'manual']
const VIEWS = ['review', 'unevaluated', 'rejected'] as const
type View = (typeof VIEWS)[number]

type Search = { view?: string; from?: string; page?: string }

function href(current: Search, patch: Partial<Search>): string {
  const next = { ...current, ...patch }
  const params = new URLSearchParams()
  if (next.view && next.view !== 'review') params.set('view', next.view)
  if (next.from) params.set('from', next.from)
  if (next.page && next.page !== '1') params.set('page', next.page)
  const s = params.toString()
  return s ? `/admin/discovery?${s}` : '/admin/discovery'
}

export default async function DiscoveryPage({ searchParams }: PageProps<'/admin/discovery'>) {
  const search = (await searchParams) as Search
  const view: View = VIEWS.includes(search.view as View) ? (search.view as View) : 'review'
  const from = SOURCES.includes(search.from ?? '') ? search.from : undefined
  const page = Math.max(1, Number(search.page) || 1)
  const db = createServiceClient()

  const list = () => {
    let q = db
      .from('companies')
      .select('id, name, domain, website, region, industry, review_reason, discovered_from, evaluated_at, company_sources(method, ats_slug, confidence)', { count: 'exact' })
    if (view === 'rejected') q = q.eq('status', 'rejected').not('evaluated_at', 'is', null)
    else if (view === 'unevaluated') q = q.eq('status', 'candidate').is('evaluated_at', null)
    else q = q.eq('status', 'candidate').not('evaluated_at', 'is', null)
    if (from) q = q.eq('discovered_from', from)
    return q.order('evaluated_at', { ascending: false, nullsFirst: true }).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  }

  const countView = (v: View) => {
    let q = db.from('companies').select('id', { count: 'exact', head: true })
    if (v === 'rejected') q = q.eq('status', 'rejected').not('evaluated_at', 'is', null)
    else if (v === 'unevaluated') q = q.eq('status', 'candidate').is('evaluated_at', null)
    else q = q.eq('status', 'candidate').not('evaluated_at', 'is', null)
    if (from) q = q.eq('discovered_from', from)
    return q
  }

  const [{ data: rows, count }, { count: reviewCount }, { count: unevaluatedCount }, { count: rejectedCount }, { data: recent }] = await Promise.all([
    list(),
    countView('review'),
    countView('unevaluated'),
    countView('rejected'),
    db
      .from('companies')
      .select('id, name, domain, review_reason, evaluated_at')
      .eq('status', 'active')
      .like('review_reason', 'Auto-approved%')
      .order('evaluated_at', { ascending: false })
      .limit(10),
  ])
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE))
  const tab = (v: View, label: string, n: number | null) => (
    <Link href={href(search, { view: v, page: undefined })} className={`rounded-full px-3 py-1 ${view === v ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
      {label}
      {n != null ? ` · ${n}` : ''}
    </Link>
  )

  return (
    <>
      <PageHeader
        title="Review"
        description="Companies the pipeline found but isn't sure about. Approve to start scraping, reject to drop."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {tab('review', 'Needs review', reviewCount)}
        {tab('unevaluated', 'Not evaluated yet', unevaluatedCount)}
        {tab('rejected', 'Rejected', rejectedCount)}
        <form className="ml-auto flex items-center gap-2" action="/admin/discovery">
          {view !== 'review' && <input type="hidden" name="view" value={view} />}
          <select name="from" defaultValue={from ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
            <option value="">any source</option>
            {SOURCES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button className="h-8 rounded-md bg-slate-900 px-3 text-white">Filter</button>
        </form>
      </div>

      <Table
        head={['Company', 'Source', view === 'unevaluated' ? 'Waiting on' : 'Why it needs a look', 'Found via', 'Evaluated', '']}
        empty={view === 'review' ? 'Nothing to review.' : view === 'unevaluated' ? 'Every candidate has been evaluated.' : 'No rejected companies.'}
      >
        {(rows ?? []).map((c) => {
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
              <Td className="max-w-sm text-xs text-slate-600">{view === 'unevaluated' ? 'Waiting for the next evaluation run' : c.review_reason}</Td>
              <Td>
                <Pill value={c.discovered_from} />
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c.evaluated_at)}</Td>
              <Td>
                {view !== 'unevaluated' && (
                  <div className="flex gap-1">
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'approve' }} label="Approve" variant="default" />
                    {view === 'review' && <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />}
                  </div>
                )}
              </Td>
            </tr>
          )
        })}
      </Table>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={href(search, { page: String(page - 1) })}>
                Previous
              </Link>
            )}
            {page < pages && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={href(search, { page: String(page + 1) })}>
                Next
              </Link>
            )}
          </div>
        </div>
      )}

      {view === 'review' && !!recent?.length && (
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
