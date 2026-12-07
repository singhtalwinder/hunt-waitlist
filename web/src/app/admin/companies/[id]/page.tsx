import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { withoutListState } from '@/lib/engine/list-state'
import { SNAPSHOT_BUCKET } from '@/lib/engine/snapshot'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { companyWebsite } from '@/lib/companies/identity'
import { createServiceClient } from '@/lib/supabase/service'
import { redetect, requeueCandidates, rerunScrape, reviewCandidate, setCompanyStatus, updateCompany, updateRecipe } from '../../actions'

const JOB_PAGE_SIZE = 50

type Search = { q?: string; page?: string }

function jobsHref(id: string, current: Search, patch: Partial<Search>): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) params.set(k, v)
  const s = params.toString()
  return s ? `/admin/companies/${id}?${s}` : `/admin/companies/${id}`
}

export default async function CompanyPage({ params, searchParams }: PageProps<'/admin/companies/[id]'>) {
  const { id } = await params
  const search = (await searchParams) as Search
  const jobPage = Math.max(1, Number(search.page) || 1)
  const q = (search.q ?? '').replace(/[%,()]/g, '')
  const db = createServiceClient()

  const from = (jobPage - 1) * JOB_PAGE_SIZE
  let jobsQuery = db
    .from('jobs')
    .select('id, title, url, location_raw, status, in_region, seniority, posted_at, first_seen_at')
    .eq('company_id', id)
    .neq('status', 'closed')
    .order('posted_at', { ascending: false, nullsFirst: false })
    .range(from, from + JOB_PAGE_SIZE)
  if (q) jobsQuery = jobsQuery.ilike('title', `%${q}%`)

  const [{ data: company }, { data: source }, { data: runs }, jobsResult, { count: openQuarantine }, { data: careersPages }] = await Promise.all([
    db.from('companies').select('*').eq('id', id).maybeSingle(),
    db.from('company_sources').select('*').eq('company_id', id).maybeSingle(),
    db.from('scrape_runs').select('*').eq('company_id', id).order('started_at', { ascending: false }).limit(25),
    jobsQuery,
    db.from('quarantine').select('id', { count: 'exact', head: true }).eq('company_id', id).is('resolved_at', null),
    db.from('company_pages').select('url, kind, source, job_count, last_seen_at').eq('company_id', id).order('job_count', { ascending: false, nullsFirst: false }),
  ])
  if (!company) notFound()

  const { data: jobRows, error: jobsError } = jobsResult
  const hasMore = (jobRows?.length ?? 0) > JOB_PAGE_SIZE
  const jobs = (jobRows ?? []).slice(0, JOB_PAGE_SIZE)
  const jobTotalLabel = q ? `${jobs.length}${hasMore ? '+' : ''}` : company.active_job_count.toLocaleString()
  const snapshotLinks = new Map<string, string>()
  const withSnapshots = (runs ?? []).filter((r) => r.snapshot_path).slice(0, 10)
  if (withSnapshots.length) {
    try {
      const { data: signed } = await db.storage.from(SNAPSHOT_BUCKET).createSignedUrls(
        withSnapshots.map((r) => r.snapshot_path!),
        3600,
      )
      for (const s of signed ?? []) if (s.path && s.signedUrl) snapshotLinks.set(s.path, s.signedUrl)
    } catch {
      // Missing bucket or expired paths should not blank the jobs list.
    }
  }

  return (
    <>
      <PageHeader title={company.name} description={`${company.domain} · discovered via ${company.discovered_from}`}>
        <div className="flex flex-wrap gap-2">
          <ActionForm action={rerunScrape} fields={{ companyId: id }} label="Re-run scrape" variant="default" />
          <ActionForm action={rerunScrape} fields={{ companyId: id, dryRun: 'true' }} label="Dry run" />
          <ActionForm action={redetect} fields={{ companyId: id }} label="Re-detect source" />
          {company.status === 'candidate' ? (
            <>
              <ActionForm action={requeueCandidates} fields={{ companyId: id }} label="Re-queue evaluation" />
              <ActionForm action={reviewCandidate} fields={{ companyId: id, decision: 'approve' }} label="Approve" variant="default" />
              <ActionForm action={reviewCandidate} fields={{ companyId: id, decision: 'reject' }} label="Reject" variant="ghost" />
            </>
          ) : company.status === 'active' ? (
            <ActionForm action={setCompanyStatus} fields={{ companyId: id, status: 'paused' }} label="Pause" variant="ghost" />
          ) : (
            <ActionForm action={setCompanyStatus} fields={{ companyId: id, status: 'active' }} label="Activate" variant="secondary" />
          )}
        </div>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Status</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Status</dt>
            <dd>
              <Pill value={company.status} />
            </dd>
            <dt className="text-slate-500">Health</dt>
            <dd>
              <Pill value={company.health} />
            </dd>
            <dt className="text-slate-500">Failures in a row</dt>
            <dd className="tabular-nums">{company.consecutive_failures}</dd>
            <dt className="text-slate-500">Last success</dt>
            <dd>{ago(company.last_success_at)}</dd>
            <dt className="text-slate-500">Next scrape</dt>
            <dd>{ago(company.next_scrape_at)}</dd>
            <dt className="text-slate-500">Industry</dt>
            <dd>{company.industry ?? '—'}</dd>
            <dt className="text-slate-500">Jobs</dt>
            <dd className="tabular-nums">{company.active_job_count.toLocaleString()} open</dd>
            <dt className="text-slate-500">Quarantined</dt>
            <dd>
              {openQuarantine ? (
                <Link className="text-amber-700 hover:underline" href={`/admin/quarantine?company=${id}`}>
                  {openQuarantine} open
                </Link>
              ) : (
                '0'
              )}
            </dd>
          </dl>
          {company.review_reason && <p className="mt-3 rounded-md bg-slate-50 p-2 text-xs text-slate-600">{company.review_reason}</p>}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">
            {company.status === 'candidate' ? 'Job source — confirm or correct' : 'Recipe'}
          </h2>
          {company.status === 'candidate' && (
            <p className="mb-3 text-xs text-slate-500">
              ATS slug is the board name in the URL, e.g. greenhouse.io/<strong>stripe</strong> or jobs.ashbyhq.com/<strong>cursor</strong>. Saving as approved starts scraping.
            </p>
          )}
          <ActionForm
            action={updateRecipe}
            fields={{ companyId: id, ...(company.status === 'candidate' ? { activate: 'true' } : {}) }}
            label={company.status === 'candidate' ? 'Save & approve' : 'Save recipe'}
            variant={company.status === 'candidate' ? 'default' : 'secondary'}
          >
            <div className="grid w-full gap-2 text-sm">
              <select name="method" defaultValue={source?.method ?? 'greenhouse'} className="h-8 rounded-md border border-slate-200 bg-white px-2">
                {SOURCE_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <Input name="atsSlug" defaultValue={source?.ats_slug ?? ''} placeholder="ATS slug (e.g. stripe)" className="h-8" />
              <Input name="url" defaultValue={source?.url ?? ''} placeholder="Page URL (for html, jsonld, browser, llm)" className="h-8" />
              <textarea
                name="config"
                defaultValue={
                  source?.config && Object.keys(withoutListState(source.config as Record<string, unknown>)).length
                    ? JSON.stringify(withoutListState(source.config as Record<string, unknown>))
                    : ''
                }
                placeholder='Config JSON, e.g. {"region":"eu"}'
                className="min-h-14 rounded-md border border-slate-200 p-2 font-mono text-xs"
              />
            </div>
          </ActionForm>
          {source && (
            <p className="mt-2 text-xs text-slate-500">
              Confidence {Math.round(source.confidence * 100)}% · detected {ago(source.detected_at)} · {source.failures} recent failures
            </p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Settings</h2>
          <ActionForm action={updateCompany} fields={{ companyId: id }} label="Save" variant="secondary">
            <div className="grid w-full gap-2 text-sm">
              <Input name="name" defaultValue={company.name} className="h-8" />
              <Input name="domain" defaultValue={company.domain} placeholder="acme.com" className="h-8" />
              <Input name="careersUrl" defaultValue={company.careers_url ?? ''} placeholder="Careers page URL" className="h-8" />
              <div className="flex gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-500">
                  Every
                  <Input name="interval" type="number" min={1} max={168} defaultValue={company.scrape_interval_hours} className="h-8 w-20" />
                  hours
                </label>
                <select name="region" defaultValue={company.region} className="h-8 rounded-md border border-slate-200 bg-white px-2">
                  {['us', 'uk', 'eu', 'other', 'unknown'].map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
              </div>
            </div>
          </ActionForm>
          <p className="mt-2 text-xs text-slate-500">
            {companyWebsite(company) ? (
              <a href={companyWebsite(company)!} target="_blank" rel="noreferrer" className="hover:underline">
                Website ↗
              </a>
            ) : (
              <span title="Known only from its job board; the site is looked for again every month">No website found yet</span>
            )}
            {company.careers_url && (
              <>
                {' · '}
                <a href={company.careers_url} target="_blank" rel="noreferrer" className="hover:underline">
                  Careers ↗
                </a>
              </>
            )}
          </p>
        </section>
      </div>

      {!!careersPages?.length && (
        <>
          <h2 className="mt-8 mb-3 text-sm font-semibold text-slate-700">Careers pages found</h2>
          <Table head={['Page', 'Kind', 'Found via', 'Jobs', 'Seen']}>
            {careersPages.map((p) => (
              <tr key={p.url}>
                <Td className="max-w-md truncate">
                  <a href={p.url} target="_blank" rel="noreferrer" className="hover:underline">
                    {p.url}
                  </a>
                </Td>
                <Td>
                  <Pill value={p.kind} />
                </Td>
                <Td className="text-slate-500">{p.source}</Td>
                <Td className="tabular-nums">{p.job_count ?? ''}</Td>
                <Td className="whitespace-nowrap text-slate-500">{ago(p.last_seen_at)}</Td>
              </tr>
            ))}
          </Table>
        </>
      )}

      <h2 className="mt-8 mb-3 text-sm font-semibold text-slate-700">Recent runs</h2>
      <Table head={['When', 'Status', 'Method', 'Found', 'New', 'Updated', 'Missing', 'Quarantined', 'Took', 'Detail']} empty="Never scraped.">
        {(runs ?? []).map((r) => (
          <tr key={r.id}>
            <Td className="whitespace-nowrap text-slate-500">{ago(r.started_at)}</Td>
            <Td>
              <Pill value={r.status} />
            </Td>
            <Td>{r.method}</Td>
            <Td className="tabular-nums">{r.jobs_found}</Td>
            <Td className="tabular-nums">{r.jobs_new || ''}</Td>
            <Td className="tabular-nums">{r.jobs_updated || ''}</Td>
            <Td className="tabular-nums">{r.jobs_missing || ''}</Td>
            <Td className="tabular-nums">{r.quarantined || ''}</Td>
            <Td className="tabular-nums text-slate-500">{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : ''}</Td>
            <Td className="max-w-md">
              {r.error_class && <Pill value={r.error_class} className="mr-2" />}
              <span className="text-xs text-slate-500">{r.error}</span>
              {r.snapshot_path && snapshotLinks.get(r.snapshot_path) && (
                <a href={snapshotLinks.get(r.snapshot_path)} className="ml-2 text-xs text-sky-700 hover:underline">
                  snapshot
                </a>
              )}
            </Td>
          </tr>
        ))}
      </Table>

      <div className="mt-8 mb-3 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-700">
          Open jobs
          <span className="ml-2 font-normal text-slate-500">{jobTotalLabel}</span>
          <Link href={`/admin/jobs?company=${id}`} className="ml-3 font-normal text-slate-400 hover:text-slate-700">
            All jobs →
          </Link>
        </h2>
        <form className="flex gap-2" action={`/admin/companies/${id}`}>
          <Input name="q" defaultValue={search.q} placeholder="Search title" className="h-8 w-56" />
          <button className="h-8 rounded-md bg-slate-900 px-3 text-sm text-white">Search</button>
          {search.q && (
            <Link href={`/admin/companies/${id}`} className="h-8 content-center text-sm text-slate-500 hover:text-slate-900">
              Clear
            </Link>
          )}
        </form>
      </div>
      {jobsError && <p className="mb-3 text-sm text-red-600">{jobsError.message}</p>}
      <Table head={['Title', 'Location', 'Posted', 'Seniority', 'Market', 'Status']} empty={jobsError ? 'Could not load jobs.' : 'No open jobs.'}>
        {(jobs ?? []).map((j) => (
          <tr key={j.id}>
            <Td>
              <Link href={`/admin/jobs/${j.id}`} className="hover:underline">
                {j.title}
              </Link>
              <a href={j.url} target="_blank" rel="noreferrer" className="ml-1.5 text-xs text-slate-400 hover:text-slate-700">
                ↗
              </a>
            </Td>
            <Td className="text-slate-500">{j.location_raw}</Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(j.posted_at ?? j.first_seen_at)}</Td>
            <Td>{j.seniority}</Td>
            <Td>{j.in_region === null ? '-' : j.in_region ? 'yes' : 'no'}</Td>
            <Td>
              <Pill value={j.status} />
            </Td>
          </tr>
        ))}
      </Table>
      {(jobPage > 1 || hasMore) && (
        <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
          <span>Page {jobPage}</span>
          <div className="flex gap-2">
            {jobPage > 1 && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={jobsHref(id, search, { page: String(jobPage - 1) })}>
                Previous
              </Link>
            )}
            {hasMore && (
              <Link className="rounded-md border border-slate-200 bg-white px-3 py-1" href={jobsHref(id, search, { page: String(jobPage + 1) })}>
                Next
              </Link>
            )}
          </div>
        </div>
      )}
    </>
  )
}
