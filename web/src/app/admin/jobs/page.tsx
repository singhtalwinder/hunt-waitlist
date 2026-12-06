import Link from 'next/link'
import { CompanyRow } from '@/components/admin/company-row'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { ROLE_FAMILY_LABELS } from '@/lib/candidate/profile'
import { ROLE_FAMILIES, SENIORITIES } from '@/lib/engine/classify'
import { WORKPLACES } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const STATUSES = ['active', 'pending_delist', 'closed'] as const
const dayAgo = () => new Date(Date.now() - 864e5).toISOString()

type Search = {
  q?: string
  status?: string
  seniority?: string
  family?: string
  workplace?: string
  market?: string
  enrich?: string
  error?: string
  new?: string
  company?: string
  page?: string
}

function href(current: Search, patch: Partial<Search>): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) params.set(k, v)
  const s = params.toString()
  return s ? `/admin/jobs?${s}` : '/admin/jobs'
}

function familyLabel(value: string | null): string {
  if (!value) return ''
  return ROLE_FAMILY_LABELS[value as keyof typeof ROLE_FAMILY_LABELS] ?? value.replace(/_/g, ' ')
}

export default async function JobsPage({ searchParams }: PageProps<'/admin/jobs'>) {
  const search = (await searchParams) as Search
  const page = Math.max(1, Number(search.page) || 1)
  const status = search.status ?? 'active'
  const q = (search.q ?? '').replace(/[%,()]/g, '')
  const db = createServiceClient()

  const from = (page - 1) * PAGE_SIZE
  let query = db
    .from('jobs')
    .select('id, title, url, location_raw, status, in_region, seniority, role_family, workplace, posted_at, first_seen_at, enriched_at, enrich_error, companies(id, name, domain)')
    .order('first_seen_at', { ascending: false })
    .range(from, from + PAGE_SIZE)
  if (status !== 'all') query = query.eq('status', status)
  if (q) query = query.or(`title.ilike.%${q}%,location_raw.ilike.%${q}%`)
  if (search.seniority) query = query.eq('seniority', search.seniority)
  if (search.family) query = query.eq('role_family', search.family)
  if (search.workplace) query = query.eq('workplace', search.workplace)
  if (search.market === 'in') query = query.eq('in_region', true)
  if (search.market === 'out') query = query.eq('in_region', false)
  if (search.enrich) query = query.is('enriched_at', null)
  if (search.error) query = query.not('enrich_error', 'is', null)
  if (search.new) query = query.gte('first_seen_at', dayAgo())
  if (search.company) query = query.eq('company_id', search.company)

  const [{ data: rows, error }, companyResult] = await Promise.all([
    query,
    search.company
      ? db.from('companies').select('id, name').eq('id', search.company).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const hasMore = (rows?.length ?? 0) > PAGE_SIZE
  const jobs = (rows ?? []).slice(0, PAGE_SIZE)
  const company = companyResult.data
  const filtered = !!(q || search.seniority || search.family || search.workplace || search.market || search.enrich || search.error || search.new || search.company || status !== 'active')

  return (
    <>
      <PageHeader
        title="Jobs"
        description={
          company
            ? `Listings at ${company.name}. Newest first.`
            : 'Listings across every company. Newest first. Open a row to inspect enrichment and the stored description.'
        }
      />

      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {(['all', ...STATUSES] as const).map((s) => (
          <Link
            key={s}
            href={href(search, { status: s === 'active' ? '' : s, page: '' })}
            className={`rounded-full px-3 py-1 ${status === s ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}
          >
            {s.replace('_', ' ')}
          </Link>
        ))}
      </div>

      <form className="mb-4 flex flex-wrap items-center gap-2 text-sm" action="/admin/jobs">
        {search.company && <input type="hidden" name="company" value={search.company} />}
        {status !== 'active' && <input type="hidden" name="status" value={status} />}
        <Input name="q" defaultValue={search.q} placeholder="Search title or location" className="h-8 w-56" />
        <select name="seniority" defaultValue={search.seniority ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any seniority</option>
          {SENIORITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select name="family" defaultValue={search.family ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any field</option>
          {ROLE_FAMILIES.map((f) => (
            <option key={f} value={f}>
              {familyLabel(f)}
            </option>
          ))}
        </select>
        <select name="workplace" defaultValue={search.workplace ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any workplace</option>
          {WORKPLACES.map((w) => (
            <option key={w} value={w}>
              {w}
            </option>
          ))}
        </select>
        <select name="market" defaultValue={search.market ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any market</option>
          <option value="in">in region</option>
          <option value="out">out of region</option>
        </select>
        <label className="flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" name="enrich" value="1" defaultChecked={!!search.enrich} />
          Not enriched
        </label>
        <label className="flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" name="error" value="1" defaultChecked={!!search.error} />
          Enrich failed
        </label>
        <label className="flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" name="new" value="1" defaultChecked={!!search.new} />
          Last 24 hours
        </label>
        <button className="h-8 rounded-md bg-slate-900 px-3 text-white">Filter</button>
        {filtered && (
          <Link href="/admin/jobs" className="text-slate-500 hover:text-slate-900">
            Clear
          </Link>
        )}
      </form>

      {error && <p className="mb-4 text-sm text-red-600">{error.message}</p>}

      <Table
        head={['Title', 'Company', 'Location', 'Seniority', 'Field', 'Workplace', 'Market', 'Posted', 'Status']}
        empty={error ? 'Could not load jobs.' : 'No jobs match these filters.'}
      >
        {jobs.map((j) => {
          const c = j.companies as { id: string; name: string; domain: string } | null
          return (
            <CompanyRow key={j.id} href={`/admin/jobs/${j.id}`}>
              <Td>
                <Link href={`/admin/jobs/${j.id}`} className="font-medium text-slate-900 hover:underline">
                  {j.title}
                </Link>
                <div className="text-xs text-slate-500">
                  <a href={j.url} target="_blank" rel="noreferrer" className="hover:underline">
                    listing ↗
                  </a>
                  {!j.enriched_at && j.status !== 'closed' && <span className="ml-1.5 text-amber-700">· not enriched</span>}
                  {j.enrich_error && <span className="ml-1.5 text-red-600">· enrich error</span>}
                </div>
              </Td>
              <Td>
                {c ? (
                  <Link href={`/admin/companies/${c.id}`} className="hover:underline">
                    {c.name}
                  </Link>
                ) : (
                  '-'
                )}
              </Td>
              <Td className="max-w-xs text-slate-500">{j.location_raw}</Td>
              <Td>{j.seniority}</Td>
              <Td className="text-slate-600">{familyLabel(j.role_family)}</Td>
              <Td>{j.workplace === 'unknown' ? <span className="text-slate-400">-</span> : j.workplace}</Td>
              <Td>{j.in_region === null ? '-' : j.in_region ? 'yes' : 'no'}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(j.posted_at ?? j.first_seen_at)}</Td>
              <Td>
                <Pill value={j.status} />
              </Td>
            </CompanyRow>
          )
        })}
      </Table>

      {(page > 1 || hasMore) && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>Page {page}</span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={href(search, { page: String(page - 1) })}>
                Previous
              </Link>
            )}
            {hasMore && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={href(search, { page: String(page + 1) })}>
                Next
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  )
}
