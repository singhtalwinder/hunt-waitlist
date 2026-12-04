import { PageHeader, Stat, Table, Td } from '@/components/admin/ui'
import { countryLabel } from '@/lib/candidate/countries'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-')
const num = (n: number) => (n ? n.toLocaleString() : '-')

/** Fewer employers than this with live roles, in a country someone picked, is a gap worth chasing. */
const THIN = 25

export default async function MarketsPage() {
  const db = createServiceClient()
  const { data, error } = await db.rpc('market_health')
  if (error) throw error
  const rows = (data ?? [])
    .map((r) => {
      const decided = r.active + r.rejected_no_source + r.rejected_other
      return { ...r, decided, conversion: pct(r.active, decided), thin: r.demand > 0 && r.job_companies < THIN }
    })
    .sort((a, b) => b.demand - a.demand || b.jobs - a.jobs)

  const thin = rows.filter((r) => r.thin)
  const stuck = rows.filter((r) => r.rejected_no_source >= 20 && r.rejected_no_source > r.active)
  const unplaced = rows.reduce((n, r) => n + r.unevaluated, 0)

  return (
    <>
      <PageHeader
        title="Markets"
        description="Per country: who wants it, what is live, and where its employers stop in the pipeline. Companies are placed by their country source, else by where their roles are, else by their domain."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Countries with jobs" value={rows.filter((r) => r.jobs > 0).length} />
        <Stat label="Thin, and wanted" value={thin.length} hint={`under ${THIN} employers with live roles`} />
        <Stat label="Stuck at no job source" value={stuck.length} hint="more rejected than active" />
        <Stat label="Waiting to be evaluated" value={unplaced.toLocaleString()} hint="in countries we can place" />
      </div>

      {!!thin.length && (
        <p className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <span className="font-medium">Gaps people are waiting on:</span>{' '}
          {thin
            .slice(0, 12)
            .map((r) => `${countryLabel(r.country)} (${r.demand} ${r.demand === 1 ? 'person' : 'people'}, ${r.job_companies} ${r.job_companies === 1 ? 'employer' : 'employers'})`)
            .join(' · ')}
          . Their companies are evaluated first and with the browser and the agent on.
        </p>
      )}

      <div className="mt-6">
        <Table
          head={['Country', 'Wanted by', 'Live jobs', 'New 7d', 'Employers', 'Found', 'Waiting', 'Review', 'No source', 'Rejected', 'Active', 'Converted']}
          empty="No data yet. Apply the market_health migration."
        >
          {rows.map((r) => (
            <tr key={r.country}>
              <Td>
                <span className="font-medium text-slate-900">{countryLabel(r.country)}</span>{' '}
                <span className="text-xs text-slate-400">{r.country}</span>
                {r.thin && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">thin</span>}
              </Td>
              <Td className="tabular-nums">{num(r.demand)}</Td>
              <Td className="tabular-nums">{num(r.jobs)}</Td>
              <Td className="tabular-nums">{num(r.jobs_7d)}</Td>
              <Td className="tabular-nums">{num(r.job_companies)}</Td>
              <Td className="tabular-nums">{num(r.pipeline)}</Td>
              <Td className="tabular-nums">{num(r.unevaluated)}</Td>
              <Td className="tabular-nums">{num(r.needs_review)}</Td>
              <Td className="tabular-nums">{num(r.rejected_no_source)}</Td>
              <Td className="tabular-nums">{num(r.rejected_other)}</Td>
              <Td className="tabular-nums">{num(r.active)}</Td>
              <Td className="tabular-nums">{r.conversion}</Td>
            </tr>
          ))}
        </Table>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Found is every company placed in the country. Converted is active out of those that were decided (active, no job source, other rejections). A country with many
        “no source” rejections and few active ones is where an adapter or a better source is missing.
      </p>
    </>
  )
}
