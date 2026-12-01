import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ago, PageHeader, Pill } from '@/components/admin/ui'
import { ROLE_FAMILY_LABELS } from '@/lib/candidate/profile'
import { htmlToText } from '@/lib/engine/text'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

function familyLabel(value: string | null): string {
  if (!value) return '-'
  return ROLE_FAMILY_LABELS[value as keyof typeof ROLE_FAMILY_LABELS] ?? value.replace(/_/g, ' ')
}

function salary(min: number | null, max: number | null, currency: string | null): string {
  if (!min && !max) return '-'
  const sym = ({ GBP: '£', EUR: '€', USD: '$' } as Record<string, string>)[currency ?? ''] ?? (currency ? `${currency} ` : '')
  const f = (n: number) => `${sym}${n.toLocaleString()}`
  if (min && max && min !== max) return `${f(min)}–${f(max)}`
  return f((max ?? min)!)
}

function list(values: string[] | null | undefined): string {
  return values?.length ? values.join(', ') : '-'
}

export default async function JobPage({ params }: PageProps<'/admin/jobs/[id]'>) {
  const { id } = await params
  const db = createServiceClient()
  const { data: job } = await db
    .from('jobs')
    .select(
      'id, company_id, external_id, url, apply_url, title, description, department, location_raw, locations, countries, regions, workplace, remote_scope, employment_type, seniority, role_family, skills, salary_min, salary_max, salary_currency, posted_at, first_seen_at, last_seen_at, missing_count, status, closed_at, close_reason, in_region, enriched_at, enrich_error, verified_at, companies(id, name, domain)',
    )
    .eq('id', id)
    .maybeSingle()
  if (!job) notFound()

  const company = job.companies as { id: string; name: string; domain: string } | null
  const description = htmlToText(job.description)

  return (
    <>
      <PageHeader title={job.title} description={company ? `${company.name} · ${company.domain}` : undefined}>
        <div className="flex flex-wrap gap-2 text-sm">
          <a href={job.url} target="_blank" rel="noreferrer" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">
            Live listing ↗
          </a>
          {job.apply_url && job.apply_url !== job.url && (
            <a href={job.apply_url} target="_blank" rel="noreferrer" className="rounded-md border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">
              Apply ↗
            </a>
          )}
          {company && (
            <Link href={`/admin/companies/${company.id}`} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">
              Company
            </Link>
          )}
          <Link href={`/admin/jobs?company=${job.company_id}`} className="rounded-md border border-slate-200 bg-white px-3 py-1.5 hover:bg-slate-50">
            All jobs here
          </Link>
        </div>
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Listing</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Status</dt>
            <dd>
              <Pill value={job.status} />
            </dd>
            <dt className="text-slate-500">Department</dt>
            <dd>{job.department || '-'}</dd>
            <dt className="text-slate-500">Employment</dt>
            <dd>{job.employment_type ? <Pill value={job.employment_type} /> : '-'}</dd>
            <dt className="text-slate-500">Salary</dt>
            <dd>{salary(job.salary_min, job.salary_max, job.salary_currency)}</dd>
            <dt className="text-slate-500">Posted</dt>
            <dd>{ago(job.posted_at)}</dd>
            <dt className="text-slate-500">External id</dt>
            <dd className="truncate font-mono text-xs">{job.external_id || '-'}</dd>
          </dl>
          {job.close_reason && (
            <p className="mt-3 rounded-md bg-slate-50 p-2 text-xs text-slate-600">
              Closed: {job.close_reason}
              {job.closed_at ? ` · ${ago(job.closed_at)}` : ''}
            </p>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Location</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Raw</dt>
            <dd>{job.location_raw || '-'}</dd>
            <dt className="text-slate-500">Parsed</dt>
            <dd>{list(job.locations)}</dd>
            <dt className="text-slate-500">Workplace</dt>
            <dd>
              <Pill value={job.workplace} />
            </dd>
            <dt className="text-slate-500">In region</dt>
            <dd>{job.in_region === null ? '-' : job.in_region ? 'yes' : 'no'}</dd>
            <dt className="text-slate-500">Remote scope</dt>
            <dd>{job.remote_scope || '-'}</dd>
            <dt className="text-slate-500">Countries</dt>
            <dd>{list(job.countries)}</dd>
            <dt className="text-slate-500">Regions</dt>
            <dd className="uppercase">{list(job.regions)}</dd>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-700">Classification</h2>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Seniority</dt>
            <dd>{job.seniority || '-'}</dd>
            <dt className="text-slate-500">Field</dt>
            <dd>{familyLabel(job.role_family)}</dd>
            <dt className="text-slate-500">Enriched</dt>
            <dd>{ago(job.enriched_at)}</dd>
            <dt className="text-slate-500">First seen</dt>
            <dd>{ago(job.first_seen_at)}</dd>
            <dt className="text-slate-500">Last seen</dt>
            <dd>
              {ago(job.last_seen_at)}
              {job.missing_count ? ` · missed ${job.missing_count}` : ''}
            </dd>
            <dt className="text-slate-500">Verified</dt>
            <dd>{ago(job.verified_at)}</dd>
          </dl>
          {job.enrich_error && <p className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-700">{job.enrich_error}</p>}
          {!!job.skills?.length && (
            <div className="mt-3 flex flex-wrap gap-1">
              {job.skills.map((s) => (
                <span key={s} className="rounded-full bg-slate-50 px-2 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">
                  {s}
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      <h2 className="mt-8 mb-3 text-sm font-semibold text-slate-700">Description</h2>
      <div className="max-h-[32rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-4">
        {description ? (
          <pre className="font-sans text-sm leading-relaxed whitespace-pre-wrap text-slate-700">{description}</pre>
        ) : (
          <p className="text-sm text-slate-400">No description stored.</p>
        )}
      </div>
    </>
  )
}
