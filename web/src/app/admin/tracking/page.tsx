import { Stat, Table, Td } from '@/components/admin/ui'
import { conversion, emptyProductStats, eventCount, ONBOARDING_STEPS, type ProductStats } from '@/lib/analytics/events'
import { parseRange, rangeQuery, rangeSince } from '@/lib/analytics/range'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

export default async function TrackingFunnelPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range)
  const qs = rangeQuery(range)
  const db = createServiceClient()
  const since = rangeSince(range)
  const { data: raw } = await db.rpc('product_stats', { p_since: since })
  const stats = (raw ?? emptyProductStats()) as unknown as ProductStats
  const apply = eventCount(stats, 'apply_cta_clicked')
  const sessions = eventCount(stats, 'session_started')
  const emails = eventCount(stats, 'email_sent')
  const opened = eventCount(stats, 'email_opened')
  const clicked = eventCount(stats, 'email_clicked')
  const stepRows = stats.onboarding_steps ?? []
  const stepUsers = new Map(stepRows.map((s) => [s.step, s.users]))
  const alertEmails = Math.max(0, emails.n - stats.digests)

  const funnel = [
    { label: 'Accounts created', value: stats.accounts, hint: `${stats.accounts_total} all time` },
    { label: 'Started onboarding', value: stats.started, hint: `${stats.started_total} opened the app` },
    { label: 'Finished onboarding', value: stats.onboarded, hint: `${stats.onboarded_total} all time${stats.resumes_skipped ? ` · ${stats.resumes_skipped} skipped a resume` : ''}` },
    { label: 'Received matches', value: stats.users_matched, hint: `${stats.matches.toLocaleString()} roles · ${stats.matches_strong} strong` },
    { label: 'Apply CTA clicked', value: apply.users, hint: apply.n ? `${apply.n} clicks` : undefined },
    { label: 'Returned for new matches', value: stats.return_visit_users, hint: stats.return_visits ? `${stats.return_visits} visits` : undefined },
  ]
  const peak = Math.max(1, ...funnel.map((f) => f.value))

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts created" value={stats.accounts} hint={`${stats.accounts_total} all time`} href={`/admin/tracking/people${qs}`} />
        <Stat
          label="Onboarded"
          value={stats.onboarded}
          hint={`${conversion(stats.onboarded, stats.accounts)} of new accounts · ${stats.started} started`}
          href={`/admin/tracking/people${qs}`}
        />
        <Stat
          label="Resumes uploaded"
          value={stats.resumes}
          hint={`${stats.resumes_total} on file${stats.resumes_skipped ? ` · ${stats.resumes_skipped} finished without one` : ''}`}
        />
        <Stat
          label="Jobs matched"
          value={stats.matches.toLocaleString()}
          hint={`${stats.matches_strong} strong · ${stats.matches_stretch} stretch · ${stats.users_matched} people`}
          href={`/admin/tracking/matches${qs}`}
        />
        <Stat label="Apply CTAs" value={apply.n} hint={apply.users ? `${apply.users} people · ${stats.marked_applied} marked applied` : 'View & apply clicks'} />
        <Stat label="Sessions" value={sessions.n} hint={sessions.users ? `${sessions.users} people` : 'Signed-in app visits'} href={`/admin/tracking/devices${qs}`} />
        <Stat
          label="Emails sent"
          value={Math.max(emails.n, stats.digests)}
          hint={`${stats.digests} weekly digest${alertEmails ? ` · ${alertEmails} alerts` : ''}${opened.n ? ` · ${opened.n} opens` : ''}${clicked.n ? ` · ${clicked.n} clicks` : ''}`}
        />
        <Stat
          label="Return visits"
          value={stats.return_visit_users}
          hint={stats.return_visits ? `${stats.return_visits} times people came back to check matches` : 'Came back to check for new matches'}
        />
      </div>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Funnel</h2>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {funnel.map((row, i) => {
          const prev = i === 0 ? row.value : funnel[i - 1].value
          return (
            <div key={row.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0">
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium text-slate-800">{row.label}</span>
                  <span className="text-xs text-slate-500">{i === 0 ? 'start' : `${conversion(row.value, prev)} of previous`}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-slate-900" style={{ width: `${Math.round((row.value / peak) * 100)}%` }} />
                </div>
                {row.hint && <p className="mt-1 text-xs text-slate-500">{row.hint}</p>}
              </div>
              <div className="w-16 text-right text-lg font-semibold tabular-nums text-slate-900">{row.value.toLocaleString()}</div>
            </div>
          )
        })}
      </div>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Onboarding steps</h2>
      <Table head={['Step', 'People', 'Of started']} empty="Step-level tracking started 2 Dec. People who finished earlier still count as onboarded above.">
        {stepRows.length
          ? ONBOARDING_STEPS.map((step) => {
              const users = stepUsers.get(step.id) ?? 0
              return (
                <tr key={step.id}>
                  <Td className="font-medium">{step.label}</Td>
                  <Td className="tabular-nums">{users}</Td>
                  <Td className="tabular-nums text-slate-500">{conversion(users, stats.started)}</Td>
                </tr>
              )
            })
          : null}
      </Table>
    </>
  )
}
