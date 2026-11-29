import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { Input } from '@/components/ui/input'
import { SNAPSHOT_BUCKET } from '@/lib/engine/snapshot'
import { SOURCE_METHODS } from '@/lib/engine/types'
import { createServiceClient } from '@/lib/supabase/service'
import { redetect, rerunScrape, setCompanyStatus, updateCompany, updateRecipe } from '../../actions'

export default async function CompanyPage({ params }: PageProps<'/admin/companies/[id]'>) {
  const { id } = await params
  const db = createServiceClient()
  const [{ data: company }, { data: source }, { data: runs }, { data: jobStatus }, { data: recentJobs }, { count: openQuarantine }] = await Promise.all([
    db.from('companies').select('*').eq('id', id).maybeSingle(),
    db.from('company_sources').select('*').eq('company_id', id).maybeSingle(),
    db.from('scrape_runs').select('*').eq('company_id', id).order('started_at', { ascending: false }).limit(25),
    db.from('jobs').select('status').eq('company_id', id).limit(5000),
    db
      .from('jobs')
      .select('id, title, url, location_raw, status, in_region, seniority, first_seen_at')
      .eq('company_id', id)
      .neq('status', 'closed')
      .order('first_seen_at', { ascending: false })
      .limit(15),
    db.from('quarantine').select('id', { count: 'exact', head: true }).eq('company_id', id).is('resolved_at', null),
  ])
  if (!company) notFound()

  const counts = (jobStatus ?? []).reduce<Record<string, number>>((acc, j) => ((acc[j.status] = (acc[j.status] ?? 0) + 1), acc), {})
  const snapshotLinks = new Map<string, string>()
  const withSnapshots = (runs ?? []).filter((r) => r.snapshot_path).slice(0, 10)
  if (withSnapshots.length) {
    const { data: signed } = await db.storage.from(SNAPSHOT_BUCKET).createSignedUrls(
      withSnapshots.map((r) => r.snapshot_path!),
      3600,
    )
    for (const s of signed ?? []) if (s.path && s.signedUrl) snapshotLinks.set(s.path, s.signedUrl)
  }

  return (
    <>
      <PageHeader title={company.name} description={`${company.domain} · discovered via ${company.discovered_from}`}>
        <div className="flex flex-wrap gap-2">
          <ActionForm action={rerunScrape} fields={{ companyId: id }} label="Re-run scrape" variant="default" />
          <ActionForm action={rerunScrape} fields={{ companyId: id, dryRun: 'true' }} label="Dry run" />
          <ActionForm action={redetect} fields={{ companyId: id }} label="Re-detect source" />
          {company.status === 'active' ? (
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
            <dt className="text-slate-500">Jobs</dt>
            <dd className="tabular-nums">
              {counts.active ?? 0} active · {counts.pending_delist ?? 0} pending · {counts.closed ?? 0} closed
            </dd>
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
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Recipe</h2>
          <ActionForm action={updateRecipe} fields={{ companyId: id }} label="Save recipe" variant="secondary">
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
                defaultValue={source?.config && Object.keys(source.config).length ? JSON.stringify(source.config) : ''}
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
            <a href={company.website ?? `https://${company.domain}`} target="_blank" rel="noreferrer" className="hover:underline">
              Website ↗
            </a>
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

      <h2 className="mt-8 mb-3 text-sm font-semibold text-slate-700">Newest open jobs</h2>
      <Table head={['Title', 'Location', 'Seniority', 'Market', 'Status', 'First seen']} empty="No open jobs.">
        {(recentJobs ?? []).map((j) => (
          <tr key={j.id}>
            <Td>
              <a href={j.url} target="_blank" rel="noreferrer" className="hover:underline">
                {j.title}
              </a>
            </Td>
            <Td className="text-slate-500">{j.location_raw}</Td>
            <Td>{j.seniority}</Td>
            <Td>{j.in_region === null ? '—' : j.in_region ? 'yes' : 'no'}</Td>
            <Td>
              <Pill value={j.status} />
            </Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(j.first_seen_at)}</Td>
          </tr>
        ))}
      </Table>
    </>
  )
}
