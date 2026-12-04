import Link from 'next/link'
import { ActionForm } from '@/components/admin/action-form'
import { LiveRefresh } from '@/components/admin/live-refresh'
import { ago, PageHeader, Pill, Stat, Table, Td } from '@/components/admin/ui'
import { emptyProductStats, eventCount, type ProductStats } from '@/lib/analytics/events'
import { selectAll } from '@/lib/db/paginate'
import { createServiceClient } from '@/lib/supabase/service'
import { queueDueScrapes } from './actions'

export const dynamic = 'force-dynamic'

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-')
const daysAgo = (days: number) => new Date(Date.now() - days * 864e5).toISOString()
const dayAgo = () => daysAgo(1)

export default async function AdminOverview() {
  const db = createServiceClient()
  const since = dayAgo()
  const weekAgo = daysAgo(7)
  const [{ data: companies }, { data: stats }, { data: failing }, { count: neverScraped }, { count: quarantineOpen }, { count: candidates }, { count: waitlist }, { count: needsReview }, { count: unevaluated }, runRows, { data: productRaw }] =
    await Promise.all([
      db.from('companies').select('status, health, active_job_count'),
      db.rpc('run_stats', { p_since: since }),
      db
        .from('scrape_runs')
        .select('id, status, error_class, error, method, started_at, companies(id, name, domain)')
        .eq('status', 'error')
        .gte('started_at', since)
        .order('started_at', { ascending: false })
        .limit(12),
      db.from('companies').select('id', { count: 'estimated', head: true }).eq('status', 'active').is('last_scraped_at', null),
      db.from('quarantine').select('id', { count: 'estimated', head: true }).is('resolved_at', null),
      db.from('candidates').select('id', { count: 'estimated', head: true }),
      db.from('waitlist').select('id', { count: 'estimated', head: true }),
      db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'candidate').not('evaluated_at', 'is', null),
      db.from('companies').select('id', { count: 'exact', head: true }).eq('status', 'candidate').is('evaluated_at', null),
      selectAll<{ status: string; jobs_new: number; dry_run: boolean }>((from, to) =>
        db
          .from('scrape_runs')
          .select('status, jobs_new, dry_run')
          .gte('started_at', since)
          .order('started_at', { ascending: false })
          .range(from, to),
      ),
      db.rpc('product_stats', { p_since: weekAgo }),
    ])
  const product = (productRaw ?? emptyProductStats()) as unknown as ProductStats
  const apply = eventCount(product, 'apply_cta_clicked')
  const sessions = eventCount(product, 'session_started')
  const emails = eventCount(product, 'email_sent')

  let companiesActive = 0
  let companiesCandidate = 0
  let jobsActive = 0
  const health: Record<string, number> = {}
  for (const c of companies ?? []) {
    if (c.status === 'active') {
      companiesActive += 1
      jobsActive += c.active_job_count ?? 0
      health[c.health] = (health[c.health] ?? 0) + 1
    } else if (c.status === 'candidate') companiesCandidate += 1
  }

  const runs: Record<string, number> = {}
  let jobsNew = 0
  for (const r of runRows) {
    runs[r.status] = (runs[r.status] ?? 0) + 1
    if (!r.dry_run) jobsNew += r.jobs_new ?? 0
  }
  const dryRuns = runs.dry_run ?? 0
  const totalRuns = Object.values(runs).reduce((a, b) => a + b, 0) - dryRuns
  const okRuns = (runs.success ?? 0) + (runs.unchanged ?? 0)

  return (
    <>
      <PageHeader title="Overview" description="Last 24 hours across the scrape engine.">
        <LiveRefresh />
      </PageHeader>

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
        <Stat label="Active companies" value={companiesActive} href="/admin/companies" />
        <Stat
          label="Needs review"
          value={needsReview ?? 0}
          hint={unevaluated ? `${unevaluated} still being evaluated` : companiesCandidate ? `${companiesCandidate} candidates` : undefined}
          href="/admin/discovery"
        />
        <Stat
          label="Run success"
          value={pct(okRuns, totalRuns)}
          hint={`${okRuns} of ${totalRuns} real runs${dryRuns ? ` · ${dryRuns} dry` : ''}`}
          href="/admin/runs"
        />
        <Stat label="Active jobs" value={jobsActive.toLocaleString()} hint="Open listings on file" href="/admin/jobs" />
        <Stat label="Jobs today" value={`+${jobsNew.toLocaleString()}`} hint="Newly written in the last 24 hours" href="/admin/jobs?new=1" />
        <Stat label="Healthy" value={health.healthy ?? 0} href="/admin/companies?health=healthy" />
        <Stat label="Degraded" value={health.degraded ?? 0} href="/admin/companies?health=degraded" />
        <Stat label="Broken" value={health.broken ?? 0} hint="Re-detection runs automatically" href="/admin/companies?health=broken" />
        <Stat label="Paused" value={health.paused ?? 0} hint="Needs a human" href="/admin/companies?health=paused" />
        <Stat label="Quarantined rows" value={quarantineOpen ?? 0} href="/admin/quarantine" />
        <Stat label="Candidates" value={candidates ?? 0} href="/admin/users" />
        <Stat label="Waitlist" value={waitlist ?? 0} href="/admin/waitlist" />
      </div>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">People · last 7 days</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts created" value={product.accounts} hint={`${product.accounts_total} all time`} href="/admin/tracking" />
        <Stat label="Onboarded" value={product.onboarded} hint={`${product.onboarded_total} all time`} href="/admin/tracking" />
        <Stat label="Jobs matched" value={product.matches.toLocaleString()} hint={`${product.users_matched} people`} href="/admin/tracking" />
        <Stat label="Apply CTAs" value={apply.n} hint={apply.users ? `${apply.users} people` : 'View & apply clicks'} href="/admin/tracking" />
        <Stat label="Sessions" value={sessions.n} hint={sessions.users ? `${sessions.users} people` : 'Signed-in app visits'} href="/admin/tracking" />
        <Stat label="Emails sent" value={Math.max(emails.n, product.digests)} hint={`${product.digests} weekly digest`} href="/admin/tracking" />
        <Stat label="Return visits" value={product.return_visit_users} hint="Came back to check for new matches" href="/admin/tracking" />
        <Stat
          label="Resumes uploaded"
          value={product.resumes}
          hint={`${product.resumes_total} on file${product.resumes_skipped ? ` · ${product.resumes_skipped} skipped` : ''}`}
          href="/admin/tracking"
        />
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
                  '-'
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
