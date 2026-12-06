import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { BULK_FORM, BulkBar, SelectAll } from '@/components/admin/bulk-bar'
import { ago, PageHeader, Pill } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import {
  ACTIONS,
  actionsFor,
  bucketSummary,
  BUCKETS,
  ENTITIES,
  pipelineHref,
  reasonInfo,
  summarizePipeline,
  type ActionId,
  type Entity,
} from '@/lib/admin/pipeline'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { companyWebsite } from '@/lib/companies/identity'
import { createServiceClient } from '@/lib/supabase/service'
import { cn } from '@/lib/utils'
import { requeueCandidates, updateRecipe } from '../actions'
import { pipelineAction } from './actions'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 50
const BUCKET_LABEL: Record<string, string> = { live: 'Live', pending: 'Pending', stuck: 'Stuck', rejected: 'Rejected', excluded: 'Outside our markets' }
const BUCKET_TONE: Record<string, string> = {
  live: 'text-emerald-700',
  pending: 'text-sky-700',
  stuck: 'text-amber-700',
  rejected: 'text-slate-500',
  excluded: 'text-slate-500',
}
const BUCKET_BLURB: Record<Entity, Record<string, string>> = {
  companies: {
    live: 'Active and scraping.',
    pending: 'Will move on their own. Push any of them to the front of its queue from here.',
    stuck: 'Nothing will move these without you. Fix, re-queue, approve or reject them.',
    rejected: 'Decided against. Bring one back for another look, or approve it by hand.',
  },
  jobs: {
    live: 'Shown to candidates.',
    pending: 'Waiting on a scheduled run. Enrich them now or close them yourself.',
    stuck: 'Failed during enrichment and will not be retried on their own.',
    excluded: 'Active, but outside the markets we serve.',
  },
}

interface CompanyRow {
  id: string
  name: string
  domain: string
  website: string | null
  country: string | null
  status: string
  consecutive_failures: number
  active_job_count: number
  review_reason: string | null
  evaluated_at: string | null
  last_scraped_at: string | null
  last_success_at: string | null
  next_scrape_at: string | null
  careers_url: string | null
  evaluate_first: boolean
  method: string | null
  ats_slug: string | null
  source_url: string | null
  last_error: string | null
  last_run_at: string | null
  reason: string | null
}

interface JobRow {
  id: string
  title: string
  url: string | null
  company_id: string | null
  company_name: string | null
  location_raw: string | null
  status: string
  first_seen_at: string
  last_seen_at: string
  missing_count: number
  enrich_error: string | null
  verified_at: string | null
  reason: string | null
}

type Search = { entity?: string; bucket?: string; reason?: string; q?: string; page?: string }

function companyActions(c: { id: string; reason: string | null; method: string | null; ats_slug: string | null; source_url: string | null; careers_url: string | null }, bucket: string) {
  if (bucket !== 'stuck') return null
  if (c.reason === 'guess') {
    return (
      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-900">Confirm or change the ATS…</summary>
        <div className="mt-1.5">
          <ActionForm action={updateRecipe} fields={{ companyId: c.id, activate: 'true' }} label="Confirm & approve" variant="default">
            <select name="method" defaultValue={c.method ?? 'greenhouse'} className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs">
              {SOURCE_METHODS.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <Input name="atsSlug" defaultValue={c.ats_slug ?? ''} placeholder="ATS slug" className="h-8 w-32" />
            <Input name="url" defaultValue={c.source_url ?? ''} placeholder="or board URL" className="h-8 w-44" />
          </ActionForm>
        </div>
      </details>
    )
  }
  if (c.reason === 'unreadable') {
    return (
      <details className="mt-1">
        <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-900">Give it a careers URL…</summary>
        <div className="mt-1.5">
          <ActionForm action={requeueCandidates} fields={{ companyId: c.id }} label="Save URL & re-evaluate" variant="default">
            <Input name="careersUrl" defaultValue={c.careers_url ?? ''} placeholder="https://…/careers" className="h-8 w-56" />
          </ActionForm>
        </div>
      </details>
    )
  }
  return null
}

function RowActions({ entity, id, ids }: { entity: Entity; id: string; ids: ActionId[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {ids.slice(0, 4).map((action) => (
        <div key={action} title={ACTIONS[action].hint}>
          <ActionForm
            action={pipelineAction}
            fields={{ entity, action, ids: id, scope: 'ids' }}
            label={ACTIONS[action].label}
            variant={action === 'reject' || action === 'close' || action === 'pause' ? 'ghost' : 'outline'}
            confirm={ACTIONS[action].confirm ? `${ACTIONS[action].label} this one?` : undefined}
          />
        </div>
      ))}
    </div>
  )
}

export default async function PipelinePage({ searchParams }: PageProps<'/admin/pipeline'>) {
  const search = (await searchParams) as Search
  const entity: Entity = ENTITIES.includes(search.entity as Entity) ? (search.entity as Entity) : 'companies'
  const bucket = (BUCKETS[entity] as readonly string[]).includes(search.bucket ?? '') ? (search.bucket as string) : 'stuck'
  const reason = search.reason ?? ''
  const q = (search.q ?? '').replace(/[%,()]/g, '').trim()
  const page = Math.max(1, Number(search.page) || 1)
  const from = (page - 1) * PAGE_SIZE
  const db = createServiceClient()

  const companyList = () => {
    let query = db
      .from('admin_company_state')
      .select('id, name, domain, website, region, country, status, health, consecutive_failures, active_job_count, review_reason, discovered_from, evaluated_at, last_scraped_at, last_success_at, next_scrape_at, careers_url, evaluate_first, method, ats_slug, source_url, last_error, last_run_at, reason')
      .eq('bucket', bucket)
    if (reason) query = query.eq('reason', reason)
    if (q) query = query.or(`name.ilike.%${q}%,domain.ilike.%${q}%`)
    return query.order('active_job_count', { ascending: false, nullsFirst: false }).order('name').range(from, from + PAGE_SIZE)
  }
  const jobList = () => {
    let query = db
      .from('admin_job_state')
      .select('id, title, url, company_id, company_name, location_raw, status, first_seen_at, last_seen_at, missing_count, enrich_error, verified_at, reason')
      .eq('bucket', bucket)
    if (reason) query = query.eq('reason', reason)
    if (q) query = query.or(`title.ilike.%${q}%,company_name.ilike.%${q}%`)
    return query.order('first_seen_at', { ascending: false }).range(from, from + PAGE_SIZE)
  }

  const [{ data: pipeline, error: pipelineError }, companyResult, jobResult] = await Promise.all([
    db.rpc('admin_pipeline'),
    entity === 'companies' ? companyList() : Promise.resolve(null),
    entity === 'jobs' ? jobList() : Promise.resolve(null),
  ])
  if (pipelineError) throw pipelineError
  const listError = companyResult?.error ?? jobResult?.error ?? null
  const companyRows = (companyResult?.data ?? []) as unknown as CompanyRow[]
  const jobRows = (jobResult?.data ?? []) as unknown as JobRow[]
  const summaries = { companies: summarizePipeline(pipeline ?? [], 'companies'), jobs: summarizePipeline(pipeline ?? [], 'jobs') }
  const summary = summaries[entity]
  const current = bucketSummary(summary, bucket)
  const reasonLine = current?.reasons.find((r) => r.reason === reason)
  const total = q ? null : reasonLine ? reasonLine.n : (current?.total ?? 0)
  const hasMore = (entity === 'companies' ? companyRows : jobRows).length > PAGE_SIZE
  const shownCompanies = companyRows.slice(0, PAGE_SIZE)
  const shownJobs = jobRows.slice(0, PAGE_SIZE)
  const shownCount = entity === 'companies' ? shownCompanies.length : shownJobs.length
  const rowActionIds = (r: string | null) => actionsFor(entity, bucket, r ?? undefined)
  const bulkActions = actionsFor(entity, bucket, reason || undefined).map((id) => ({ id, label: ACTIONS[id].label, hint: ACTIONS[id].hint, confirm: !!ACTIONS[id].confirm }))
  const link = (patch: { entity?: Entity; bucket?: string; reason?: string; q?: string; page?: number }) =>
    pipelineHref({ entity, bucket, reason, q, ...patch })

  return (
    <>
      <PageHeader
        title={`${entity === 'companies' ? 'Companies' : 'Jobs'} · ${BUCKET_LABEL[bucket]}`}
        description={reasonLine ? `${reasonLine.label}. ${reasonLine.hint}` : BUCKET_BLURB[entity][bucket]}
      >
        <Link href="/admin" className="text-sm text-slate-500 hover:text-slate-900">
          ← Overview
        </Link>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {ENTITIES.map((e) => (
          <Link
            key={e}
            href={pipelineHref({ entity: e, bucket: BUCKETS[e].includes(bucket as never) ? bucket : 'stuck' })}
            className={cn('rounded-full px-3 py-1', entity === e ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200')}
          >
            {e === 'companies' ? 'Companies' : 'Jobs'} · {summaries[e].total.toLocaleString()}
          </Link>
        ))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        {BUCKETS[entity].map((b) => {
          const n = bucketSummary(summary, b)?.total ?? 0
          return (
            <Link
              key={b}
              href={pipelineHref({ entity, bucket: b })}
              className={cn('rounded-full px-3 py-1', bucket === b ? 'bg-slate-900 text-white' : 'bg-white ring-1 ring-slate-200')}
            >
              <span className={bucket === b ? '' : BUCKET_TONE[b]}>{BUCKET_LABEL[b]}</span> · {n.toLocaleString()}
            </Link>
          )
        })}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <Link href={link({ reason: '' })} className={cn('rounded-full px-3 py-1', !reason ? 'bg-slate-200 text-slate-900' : 'bg-white ring-1 ring-slate-200')}>
          All reasons · {(current?.total ?? 0).toLocaleString()}
        </Link>
        {(current?.reasons ?? []).map((r) => (
          <Link
            key={r.reason}
            href={link({ reason: r.reason })}
            title={r.hint}
            className={cn('max-w-80 truncate rounded-full px-3 py-1', reason === r.reason ? 'bg-slate-200 text-slate-900' : 'bg-white ring-1 ring-slate-200')}
          >
            {r.label} · {r.n.toLocaleString()}
          </Link>
        ))}
      </div>

      <form action="/admin/pipeline" className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="entity" value={entity} />
        <input type="hidden" name="bucket" value={bucket} />
        {reason && <input type="hidden" name="reason" value={reason} />}
        <Input name="q" defaultValue={q} placeholder={entity === 'companies' ? 'Search name or domain' : 'Search title or company'} className="h-8 w-64" />
        <button className="h-8 rounded-md bg-slate-900 px-3 text-white">Search</button>
        {q && (
          <Link href={link({ q: '' })} className="text-slate-500 hover:text-slate-900">
            Clear
          </Link>
        )}
        <span className="ml-auto text-xs text-slate-500">
          {total != null ? `${total.toLocaleString()} ${total === 1 ? 'row' : 'rows'}` : 'matching your search'} · page {page}
        </span>
      </form>

      <BulkBar action={pipelineAction} entity={entity} bucket={bucket} reason={reason} q={q} matching={total} actions={bulkActions} />

      {listError && <p className="mb-4 text-sm text-red-600">{listError.message}</p>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2">{shownCount > 0 && <SelectAll />}</th>
              {(entity === 'companies' ? ['Company', 'Why', 'Source', 'Jobs', 'Scraped', 'Actions'] : ['Job', 'Company', 'Why', 'Seen', 'Actions']).map((h) => (
                <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shownCount === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-10 text-center text-slate-400">
                  {q ? 'Nothing matches that search.' : 'Nothing here.'}
                </td>
              </tr>
            )}
            {entity === 'companies' &&
              shownCompanies.map((c) => {
                const info = reasonInfo('companies', bucket, c.reason ?? '')
                const site = companyWebsite({ domain: c.domain, website: c.website })
                return (
                  <tr key={c.id} className="align-top">
                    <td className="px-3 py-2">
                      <input type="checkbox" name="ids" value={c.id} form={BULK_FORM} aria-label={`Select ${c.name}`} />
                    </td>
                    <td className="px-3 py-2">
                      <Link href={`/admin/companies/${c.id}`} className="font-medium text-slate-900 hover:underline">
                        {c.name}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {site ? (
                          <a href={site} target="_blank" rel="noreferrer" className="hover:underline">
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
                        {c.country && <span className="ml-1 uppercase text-slate-400">· {c.country}</span>}
                        {c.evaluate_first && <span className="ml-1 text-sky-700">· next in line</span>}
                      </div>
                    </td>
                    <td className="max-w-md px-3 py-2 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">{info.label}</div>
                      {c.last_error ? (
                        <div className="line-clamp-2 text-slate-500">{c.last_error}</div>
                      ) : c.review_reason ? (
                        <div className="line-clamp-3 text-slate-500">{c.review_reason}</div>
                      ) : null}
                      <div className="text-slate-400">
                        {c.consecutive_failures ? `${c.consecutive_failures} failures in a row · ` : ''}
                        {c.last_run_at ? `last run ${ago(c.last_run_at)}` : c.evaluated_at ? `evaluated ${ago(c.evaluated_at)}` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {c.method ? (
                        <>
                          <Pill value={c.method} />
                          {c.ats_slug && <div className="mt-0.5 text-slate-500">{c.ats_slug}</div>}
                        </>
                      ) : (
                        <span className="text-slate-400">none</span>
                      )}
                    </td>
                    <td className="px-3 py-2 tabular-nums">
                      {c.active_job_count ? (
                        <Link href={`/admin/jobs?company=${c.id}`} className="hover:underline">
                          {c.active_job_count.toLocaleString()}
                        </Link>
                      ) : (
                        <span className="text-slate-400">0</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                      {c.last_success_at ? `ok ${ago(c.last_success_at)}` : c.last_scraped_at ? `tried ${ago(c.last_scraped_at)}` : 'never'}
                      {c.status === 'active' && c.next_scrape_at && <div className="text-slate-400">next {ago(c.next_scrape_at)}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <RowActions entity="companies" id={c.id} ids={rowActionIds(c.reason)} />
                      {companyActions({ id: c.id, reason: c.reason, method: c.method, ats_slug: c.ats_slug, source_url: c.source_url, careers_url: c.careers_url }, bucket)}
                    </td>
                  </tr>
                )
              })}
            {entity === 'jobs' &&
              shownJobs.map((j) => {
                const info = reasonInfo('jobs', bucket, j.reason ?? '')
                return (
                  <tr key={j.id} className="align-top">
                    <td className="px-3 py-2">
                      <input type="checkbox" name="ids" value={j.id} form={BULK_FORM} aria-label={`Select ${j.title}`} />
                    </td>
                    <td className="max-w-sm px-3 py-2">
                      <Link href={`/admin/jobs/${j.id}`} className="font-medium text-slate-900 hover:underline">
                        {j.title}
                      </Link>
                      <div className="text-xs text-slate-500">
                        {j.url && (
                          <a href={j.url} target="_blank" rel="noreferrer" className="hover:underline">
                            listing ↗
                          </a>
                        )}
                        {j.location_raw && <span> · {j.location_raw}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {j.company_id ? (
                        <Link href={`/admin/companies/${j.company_id}`} className="hover:underline">
                          {j.company_name}
                        </Link>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td className="max-w-md px-3 py-2 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">{info.label}</div>
                      {j.enrich_error && <div className="line-clamp-2 text-red-600">{j.enrich_error}</div>}
                      {j.status === 'pending_delist' && (
                        <div className="text-slate-400">
                          missing {j.missing_count}× · {j.verified_at ? `checked ${ago(j.verified_at)}` : 'not checked yet'}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-500">
                      first {ago(j.first_seen_at)}
                      <div className="text-slate-400">last {ago(j.last_seen_at)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <RowActions entity="jobs" id={j.id} ids={rowActionIds(j.reason)} />
                    </td>
                  </tr>
                )
              })}
          </tbody>
        </table>
      </div>

      {(page > 1 || hasMore) && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>Page {page}</span>
          <div className="flex gap-2">
            {page > 1 && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={link({ page: page - 1 })}>
                Previous
              </Link>
            )}
            {hasMore && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={link({ page: page + 1 })}>
                Next
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  )
}
