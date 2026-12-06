import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { CompanyRow } from '@/components/admin/company-row'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { DOMAIN_UNVERIFIED } from '@/lib/db/types'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { companyWebsite } from '@/lib/companies/identity'
import { createServiceClient } from '@/lib/supabase/service'
import { addCompany } from '../actions'

const PAGE_SIZE = 50
const HEALTH = ['healthy', 'degraded', 'broken', 'paused']
const STATUS = ['active', 'candidate', 'paused', 'rejected']

type Search = { q?: string; health?: string; status?: string; method?: string; flagged?: string; page?: string }

function href(current: Search, patch: Partial<Search>): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) params.set(k, v)
  const s = params.toString()
  return s ? `/admin/companies?${s}` : '/admin/companies'
}

export default async function CompaniesPage({ searchParams }: PageProps<'/admin/companies'>) {
  const search = (await searchParams) as Search
  const page = Math.max(1, Number(search.page) || 1)
  const db = createServiceClient()

  // An inner join is only needed when filtering by method; otherwise companies without a recipe must still show.
  const sourceJoin = search.method ? 'company_sources!inner(method)' : 'company_sources(method)'
  let query = db
    .from('companies')
    .select(`id, name, domain, region, status, health, consecutive_failures, active_job_count, last_success_at, next_scrape_at, review_reason, ${sourceJoin}`, {
      count: 'exact',
    })
    .eq('status', search.status || 'active')
    .order('active_job_count', { ascending: false })
    .order('consecutive_failures', { ascending: false })
    .order('name')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (search.method) query = query.eq('company_sources.method', search.method)
  if (search.health) query = query.eq('health', search.health)
  if (search.flagged) query = query.like('review_reason', `${DOMAIN_UNVERIFIED}%`)
  if (search.q) query = query.or(`name.ilike.%${search.q.replace(/[%,()]/g, '')}%,domain.ilike.%${search.q.replace(/[%,()]/g, '')}%`)

  const { data: companies, count, error } = await query
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE))

  return (
    <>
      <PageHeader title="Companies" description={`${count ?? 0} companies match. Sorted by open jobs.`}>
        <ActionForm action={addCompany} label="Add company" variant="default">
          <Input name="domain" placeholder="acme.com" className="h-8 w-40" required />
          <Input name="name" placeholder="Name (optional)" className="h-8 w-40" />
        </ActionForm>
      </PageHeader>

      <form className="mb-4 flex flex-wrap items-center gap-2 text-sm" action="/admin/companies">
        <Input name="q" defaultValue={search.q} placeholder="Search name or domain" className="h-8 w-56" />
        <select name="status" defaultValue={search.status ?? 'active'} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          {STATUS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select name="health" defaultValue={search.health ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any health</option>
          {HEALTH.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
        <select name="method" defaultValue={search.method ?? ''} className="h-8 rounded-md border border-slate-200 bg-white px-2">
          <option value="">any method</option>
          {SOURCE_METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-slate-600">
          <input type="checkbox" name="flagged" value="1" defaultChecked={!!search.flagged} />
          Domain unverified
        </label>
        <button className="h-8 rounded-md bg-slate-900 px-3 text-white">Filter</button>
        {(search.q || search.health || search.method || search.status || search.flagged) && (
          <Link href="/admin/companies" className="text-slate-500 hover:text-slate-900">
            Clear
          </Link>
        )}
      </form>

      {error && <p className="mb-4 text-sm text-red-600">{error.message}</p>}

      <Table head={['Company', 'Method', 'Health', 'Failures', 'Jobs', 'Last success', 'Next scrape', 'Region']} empty="No companies match these filters.">
        {(companies ?? []).map((c) => {
          const source = (Array.isArray(c.company_sources) ? c.company_sources[0] : c.company_sources) as { method: string } | null
          return (
            <CompanyRow key={c.id} href={`/admin/companies/${c.id}`}>
              <Td>
                <Link href={`/admin/companies/${c.id}`} className="font-medium text-slate-900 hover:underline">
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
                  {c.review_reason?.startsWith(DOMAIN_UNVERIFIED) && <span className="ml-1.5 text-amber-700">· check domain</span>}
                </div>
              </Td>
              <Td>{source?.method ?? <span className="text-amber-700">none</span>}</Td>
              <Td>
                <Pill value={c.health} />
              </Td>
              <Td className="tabular-nums">{c.consecutive_failures || ''}</Td>
              <Td className="tabular-nums">{c.active_job_count}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c.last_success_at)}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c.next_scrape_at)}</Td>
              <Td className="uppercase text-slate-500">{c.region}</Td>
            </CompanyRow>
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
    </>
  )
}
