import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { companyWebsite } from '@/lib/companies/identity'
import { createServiceClient } from '@/lib/supabase/service'
import { requeueCandidates, reviewCandidate, updateRecipe } from '../actions'

const PAGE_SIZE = 50
const SOURCES = ['a16z', 'yc', 'seed', 'industry_seeds', 'wikidata', 'sec', 'jobposting', 'hn_hiring', 'simplify', 'remote_in_tech', 'common_crawl', 'wayback', 'workable_search', 'web_search', 'outbound_link', 'ats_probe', 'manual', 'user_submission']
const VIEWS = ['review', 'unevaluated', 'rejected'] as const
const KINDS = ['guess', 'timeout', 'unreadable', 'empty', 'unsupported'] as const
type View = (typeof VIEWS)[number]
type Kind = (typeof KINDS)[number]

type Search = { view?: string; from?: string; kind?: string; page?: string }

function href(current: Search, patch: Partial<Search>): string {
  const next = { ...current, ...patch }
  const params = new URLSearchParams()
  if (next.view && next.view !== 'review') params.set('view', next.view)
  if (next.from) params.set('from', next.from)
  if (next.kind) params.set('kind', next.kind)
  if (next.page && next.page !== '1') params.set('page', next.page)
  const s = params.toString()
  return s ? `/admin/discovery?${s}` : '/admin/discovery'
}

function reviewKind(reason: string | null | undefined): Kind | 'other' {
  if (!reason) return 'other'
  if (reason.startsWith('Source is a guess')) return 'guess'
  if (reason.startsWith('Evaluation error:')) return 'timeout'
  if (reason.includes('no adapter yet')) return 'unsupported'
  if (reason.startsWith('Job source found but no open roles') || reason.startsWith('Careers page says there are no open roles')) return 'empty'
  if (reason.startsWith('No readable job source') || reason.startsWith('Careers page found')) return 'unreadable'
  return 'other'
}

function applyKind<T extends { like: (col: string, val: string) => T; or: (val: string) => T }>(q: T, kind: Kind): T {
  if (kind === 'guess') return q.like('review_reason', 'Source is a guess%')
  if (kind === 'timeout') return q.like('review_reason', 'Evaluation error:%')
  if (kind === 'unsupported') return q.like('review_reason', '%no adapter yet%')
  if (kind === 'empty') return q.or('review_reason.like.Job source found but no open roles%,review_reason.like.Careers page says there are no open roles%')
  return q.or('review_reason.like.No readable job source%,review_reason.like.Careers page found%')
}

const KIND_LABEL: Record<Kind, string> = {
  guess: 'Guessed ATS',
  timeout: 'Timed out',
  unreadable: 'Unreadable board',
  empty: 'No open roles',
  unsupported: 'Unsupported ATS',
}

export default async function DiscoveryPage({ searchParams }: PageProps<'/admin/discovery'>) {
  const search = (await searchParams) as Search
  const view: View = VIEWS.includes(search.view as View) ? (search.view as View) : 'review'
  const from = SOURCES.includes(search.from ?? '') ? search.from : undefined
  const kind = KINDS.includes(search.kind as Kind) ? (search.kind as Kind) : undefined
  const page = Math.max(1, Number(search.page) || 1)
  const db = createServiceClient()

  const list = () => {
    let q = db
      .from('companies')
      .select('id, name, domain, website, region, industry, review_reason, discovered_from, evaluated_at, careers_url, company_sources(method, ats_slug, confidence, url)', { count: 'exact' })
    if (view === 'rejected') q = q.eq('status', 'rejected').not('evaluated_at', 'is', null)
    else if (view === 'unevaluated') q = q.eq('status', 'candidate').is('evaluated_at', null)
    else q = q.eq('status', 'candidate').not('evaluated_at', 'is', null)
    if (from) q = q.eq('discovered_from', from)
    if (kind && view === 'review') q = applyKind(q, kind)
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

  const countKind = (k: Kind) => {
    let q = db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'candidate').not('evaluated_at', 'is', null)
    if (from) q = q.eq('discovered_from', from)
    return applyKind(q, k)
  }

  const [{ data: rows, count }, { count: reviewCount }, { count: unevaluatedCount }, { count: rejectedCount }, { count: timeoutCount }, { data: recent }] = await Promise.all([
    list(),
    countView('review'),
    countView('unevaluated'),
    countView('rejected'),
    countKind('timeout'),
    db
      .from('companies')
      .select('id, name, domain, review_reason, evaluated_at')
      .eq('status', 'active')
      .like('review_reason', 'Auto-approved%')
      .order('evaluated_at', { ascending: false })
      .limit(10),
  ])
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE))
  // Employers candidates pasted into "add an employer". Read-only; an error (table not migrated yet) just hides the list.
  const { data: submissions } = await db
    .from('employer_submissions')
    .select('id, user_id, submitted_url, domain, company_id, status, detail, jobs_found, created_at')
    .order('created_at', { ascending: false })
    .limit(25)
  const submitterIds = [...new Set((submissions ?? []).map((s) => s.user_id))]
  const { data: submitters } = submitterIds.length ? await db.from('profiles').select('id, email').in('id', submitterIds) : { data: [] }
  const emailById = new Map((submitters ?? []).map((p) => [p.id, p.email]))
  const tab = (v: View, label: string, n: number | null) => (
    <Link href={href({ ...search, kind: undefined }, { view: v, page: undefined })} className={`rounded-full px-3 py-1 ${view === v ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>
      {label}
      {n != null ? ` · ${n}` : ''}
    </Link>
  )

  return (
    <>
      <PageHeader
        title="Review"
        description="Confirm or correct the job source, then approve. Timeouts can go back on the evaluation queue."
      >
        {view === 'review' && !!timeoutCount && (
          <ActionForm
            action={requeueCandidates}
            fields={{ scope: 'timeouts' }}
            label={`Re-queue ${timeoutCount} timeouts`}
            variant="default"
            confirm={`Put ${timeoutCount} timed-out companies back on the evaluation queue?`}
          />
        )}
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        {tab('review', 'Needs review', reviewCount)}
        {tab('unevaluated', 'Not evaluated yet', unevaluatedCount)}
        {tab('rejected', 'Rejected', rejectedCount)}
        <form className="ml-auto flex flex-wrap items-center gap-2" action="/admin/discovery">
          {view !== 'review' && <input type="hidden" name="view" value={view} />}
          <select name="kind" defaultValue={kind ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2" disabled={view !== 'review'}>
            <option value="">any reason</option>
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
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
        head={['Company', 'Why it needs a look', 'Job source']}
        empty={view === 'review' ? 'Nothing to review.' : view === 'unevaluated' ? 'Every candidate has been evaluated.' : 'No rejected companies.'}
      >
        {(rows ?? []).map((c) => {
          const source = (Array.isArray(c.company_sources) ? c.company_sources[0] : c.company_sources) as {
            method: string
            ats_slug: string | null
            confidence: number
            url: string | null
          } | null
          const rowKind = reviewKind(c.review_reason)
          return (
            <tr key={c.id}>
              <Td>
                <Link href={`/admin/companies/${c.id}`} className="font-medium hover:underline">
                  {c.name}
                </Link>
                <div className="text-xs text-slate-500">
                  {companyWebsite(c) ? (
                    <a href={companyWebsite(c)!} target="_blank" rel="noreferrer" className="hover:underline">
                      {c.domain} ↗
                    </a>
                  ) : (
                    <span>job board only</span>
                  )}
                  {c.careers_url && (
                    <>
                      {' · '}
                      <a href={c.careers_url} target="_blank" rel="noreferrer" className="hover:underline">
                        careers ↗
                      </a>
                    </>
                  )}
                  {' · '}
                  <Pill value={c.discovered_from} />
                </div>
              </Td>
              <Td className="max-w-md text-xs text-slate-600">
                {view === 'unevaluated' ? 'Waiting for the next evaluation run' : c.review_reason}
                <div className="mt-1 text-slate-400">{ago(c.evaluated_at)}</div>
              </Td>
              <Td>
                {view === 'review' && rowKind === 'guess' ? (
                  <div className="space-y-2">
                    <ActionForm action={updateRecipe} fields={{ companyId: c.id, activate: 'true' }} label="Confirm ATS" variant="default">
                      <select name="method" defaultValue={source?.method ?? 'greenhouse'} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs">
                        {SOURCE_METHODS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                      <Input name="atsSlug" defaultValue={source?.ats_slug ?? ''} placeholder="ATS slug" className="h-8 w-32" />
                      <Input name="url" defaultValue={source?.url ?? ''} placeholder="or board URL" className="h-8 w-48" />
                    </ActionForm>
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />
                  </div>
                ) : view === 'review' && (rowKind === 'timeout' || rowKind === 'empty') ? (
                  <div className="flex flex-wrap gap-1">
                    <ActionForm action={requeueCandidates} fields={{ companyId: c.id }} label="Re-queue" variant="default" />
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />
                  </div>
                ) : view === 'review' && rowKind === 'unreadable' ? (
                  <div className="space-y-2">
                    <ActionForm action={requeueCandidates} fields={{ companyId: c.id }} label="Save URL & re-queue" variant="default">
                      <Input name="careersUrl" defaultValue={c.careers_url ?? ''} placeholder="https://…/careers" className="h-8 w-64" />
                    </ActionForm>
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />
                  </div>
                ) : view === 'review' ? (
                  <div className="flex flex-wrap gap-1">
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'approve' }} label="Approve anyway" variant="secondary" />
                    <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'reject' }} label="Reject" variant="ghost" />
                  </div>
                ) : view !== 'unevaluated' ? (
                  <ActionForm action={reviewCandidate} fields={{ companyId: c.id, decision: 'approve' }} label="Approve" variant="default" />
                ) : null}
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

      {!!submissions?.length && (
        <>
          <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Employers added by candidates</h2>
          <Table head={['Submitted', 'By', 'Status', 'Outcome', 'Jobs']}>
            {submissions.map((s) => (
              <tr key={s.id}>
                <Td>
                  <a href={s.submitted_url} target="_blank" rel="noreferrer noopener" className="break-all font-medium hover:underline">
                    {s.submitted_url.replace(/^https?:\/\//, '')} ↗
                  </a>
                  <div className="text-xs text-slate-500">
                    {s.company_id ? (
                      <Link href={`/admin/companies/${s.company_id}`} className="hover:underline">
                        company
                      </Link>
                    ) : (
                      s.domain
                    )}
                    {' · '}
                    {ago(s.created_at)}
                  </div>
                </Td>
                <Td className="text-xs text-slate-600">{emailById.get(s.user_id) ?? '-'}</Td>
                <Td>
                  <Pill value={s.status} />
                </Td>
                <Td className="max-w-md text-xs text-slate-600">{s.detail ?? '-'}</Td>
                <Td className="whitespace-nowrap text-slate-600">{s.jobs_found ?? '-'}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </>
  )
}
