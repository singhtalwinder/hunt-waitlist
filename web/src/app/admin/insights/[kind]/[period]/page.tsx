/* eslint-disable @next/next/no-img-element -- admin preview of server-rendered PNG cards */
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ActionForm } from '@/components/admin/action-form'
import { PageHeader, Pill } from '@/components/admin/ui'
import { ReportView } from '@/components/insights/report-view'
import { isInsightKind, parsePeriodKey } from '@/lib/insights/periods'
import { postLength } from '@/lib/social/job-tweet'
import { cardImagePath } from '@/lib/insights/seo'
import { getReport } from '@/lib/insights/store'
import { createServiceClient } from '@/lib/supabase/service'
import { generateInsight, publishReport, unpublishReport } from '../../actions'

export const dynamic = 'force-dynamic'

export default async function InsightReportAdminPage({ params }: { params: Promise<{ kind: string; period: string }> }) {
  const { kind, period } = await params
  if (!isInsightKind(kind) || !parsePeriodKey(kind, period)) notFound()
  const row = await getReport(createServiceClient(), kind, period)
  if (!row) notFound()
  const p = row.payload
  const hasPage = kind !== 'daily'

  return (
    <>
      <PageHeader title={p.title} description={`${row.kind} · ${row.period_key}${p.theme ? ` · theme: ${p.theme}` : ''}`}>
        <div className="flex flex-wrap items-center gap-3">
          <Pill value={row.status} />
          {hasPage && row.status === 'draft' && <ActionForm action={publishReport} fields={{ id: row.id }} label="Publish" variant="default" confirm="Publish this report to /insights?" />}
          {hasPage && row.status === 'published' && (
            <>
              <Link href={`/insights/${row.kind}/${row.period_key}`} className="text-sm text-primary hover:underline">
                View public page
              </Link>
              <ActionForm action={unpublishReport} fields={{ id: row.id }} label="Unpublish" confirm="Unpublish? The page will return 404." />
            </>
          )}
          {row.status === 'draft' && (
            <ActionForm
              action={generateInsight}
              fields={{ kind: row.kind, key: row.period_key, overwrite: 'true', notify: 'false' }}
              label="Rebuild draft"
              confirm="Rebuild from current data? The numbers may change."
            />
          )}
          <ActionForm action={generateInsight} fields={{ kind: row.kind, key: row.period_key, overwrite: 'true', notify: 'true' }} label={row.status === 'draft' ? 'Rebuild and email' : 'Email draft again'} />
        </div>
      </PageHeader>

      <div className="mb-8 grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">X post · {postLength(p.x.post)} characters</h2>
          <pre className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{p.x.post}</pre>
        </section>
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">Thread · {p.x.thread.length} posts</h2>
          <ol className="space-y-2 text-sm text-slate-700">
            {p.x.thread.map((t, i) => (
              <li key={i} className="rounded-md bg-slate-50 p-2">
                <span className="mr-2 text-xs text-slate-400">{postLength(t)}</span>
                {t}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Graphics</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {p.cards.map((c) => (
            <figure key={c.id} className="rounded-lg border border-slate-200 bg-white p-2">
              <img src={cardImagePath(row.kind, row.period_key, c.id)} width={1600} height={900} loading="lazy" alt={c.title} className="w-full rounded" />
              <figcaption className="flex items-center justify-between px-1 pt-2 text-xs text-slate-500">
                <span>{c.id}</span>
                <a href={`${cardImagePath(row.kind, row.period_key, c.id)}?download=1`} className="text-primary hover:underline">
                  Download PNG
                </a>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {hasPage && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-slate-800">Page preview</h2>
          <div className="rounded-lg border border-slate-200 bg-white p-6 md:p-10">
            <div className="mx-auto max-w-3xl">
              <ReportView row={row} />
            </div>
          </div>
        </section>
      )}
    </>
  )
}
