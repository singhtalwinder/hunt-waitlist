import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Stat, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'
import { queueDueScrapes } from './actions'

type Overview = {
  companies_active: number
  companies_candidate: number
  companies_by_health: Record<string, number>
  jobs_active: number
  jobs_active_in_region: number
  jobs_new_24h: number
  jobs_closed_24h: number
  jobs_unenriched: number
  runs_24h: Record<string, number>
  quarantine_open: number
  candidates: number
  waitlist: number
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—')
const dayAgo = () => new Date(Date.now() - 864e5).toISOString()

export default async function AdminOverview() {
  const db = createServiceClient()
  const since = dayAgo()
  const [{ data: overview }, { data: stats }, { data: failing }, { count: neverScraped }] = await Promise.all([
    db.rpc('admin_overview'),
    db.rpc('run_stats', { p_since: since }),
    db
      .from('scrape_runs')
      .select('id, status, error_class, error, method, started_at, companies(id, name, domain)')
      .eq('status', 'error')
      .gte('started_at', since)
      .order('started_at', { ascending: false })
      .limit(12),
    db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'active').is('last_scraped_at', null),
  ])
  const o = (overview ?? {}) as Overview
  const runs = o.runs_24h ?? {}
  const dryRuns = runs.dry_run ?? 0
  const totalRuns = Object.values(runs).reduce((a, b) => a + b, 0) - dryRuns
  const okRuns = (runs.success ?? 0) + (runs.unchanged ?? 0)
  const health = o.companies_by_health ?? {}

  return (
    <>
      <PageHeader title="Overview" description="Last 24 hours across the scrape engine." />

      {!!neverScraped && (
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p>
            <span className="font-medium">{neverScraped.toLocaleString()} companies have never had jobs saved.</span>{' '}
            {dryRuns > 0 && (
              <>
                The latest {dryRuns.toLocaleString()} runs were dry runs: they count jobs found but do not write them, so
                the companies list stays at 0.
              </>
            )}
          </p>
          <div className="mt-3">
            <ActionForm
              action={queueDueScrapes}
              label="Queue a real scrape"
              variant="default"
              confirm="Scrape every company that has never been written to? This writes jobs."
            />
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active companies" value={o.companies_active ?? 0} hint={`${o.companies_candidate ?? 0} awaiting review`} href="/admin/companies" />
        <Stat
          label="Run success"
          value={pct(okRuns, totalRuns)}
          hint={`${okRuns} of ${totalRuns} real runs${dryRuns ? ` · ${dryRuns} dry` : ''}`}
          href="/admin/runs"
        />
        <Stat label="Matchable jobs" value={(o.jobs_active_in_region ?? 0).toLocaleString()} hint={`${(o.jobs_active ?? 0).toLocaleString()} active overall`} />
        <Stat label="Jobs today" value={`+${o.jobs_new_24h ?? 0}`} hint={`${o.jobs_closed_24h ?? 0} closed · ${o.jobs_unenriched ?? 0} waiting for enrichment`} />
        <Stat label="Healthy" value={health.healthy ?? 0} href="/admin/companies?health=healthy" />
        <Stat label="Degraded" value={health.degraded ?? 0} href="/admin/companies?health=degraded" />
        <Stat label="Broken" value={health.broken ?? 0} hint="Re-detection runs automatically" href="/admin/companies?health=broken" />
        <Stat label="Paused" value={health.paused ?? 0} hint="Needs a human" href="/admin/companies?health=paused" />
        <Stat label="Quarantined rows" value={o.quarantine_open ?? 0} href="/admin/quarantine" />
        <Stat label="Candidates" value={o.candidates ?? 0} href="/admin/users" />
        <Stat label="Waitlist" value={o.waitlist ?? 0} href="/admin/waitlist" />
      </div>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">By method</h2>
      <Table head={['Method', 'Runs', 'OK', 'Suspicious', 'Failed', 'Success', 'Top error']} empty="No runs in the last 24 hours.">
        {(stats ?? []).map((s) => (
          <tr key={s.method}>
            <Td className="font-medium">
              <Link href={`/admin/companies?method=${s.method}`} className="hover:underline">
                {s.method}
              </Link>
            </Td>
            <Td className="tabular-nums">{s.total}</Td>
            <Td className="tabular-nums">{s.ok}</Td>
            <Td className="tabular-nums">{s.soft}</Td>
            <Td className="tabular-nums">{s.failed}</Td>
            <Td className={`tabular-nums font-medium ${s.total && s.ok / s.total < 0.8 ? 'text-red-600' : 'text-slate-900'}`}>{pct(s.ok, s.total)}</Td>
            <Td>
              <Pill value={s.top_error} />
            </Td>
          </tr>
        ))}
      </Table>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Recent failures</h2>
      <Table head={['Company', 'Method', 'Error', 'When']} empty="No failures in the last 24 hours.">
        {(failing ?? []).map((r) => {
          const company = r.companies as { id: string; name: string; domain: string } | null
          return (
            <tr key={r.id}>
              <Td>
                {company ? (
                  <Link href={`/admin/companies/${company.id}`} className="font-medium hover:underline">
                    {company.name}
                  </Link>
                ) : (
                  '—'
                )}
              </Td>
              <Td>{r.method}</Td>
              <Td>
                <div className="flex items-start gap-2">
                  <Pill value={r.error_class} />
                  <span className="line-clamp-2 text-xs text-slate-500">{r.error}</span>
                </div>
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(r.started_at)}</Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}
