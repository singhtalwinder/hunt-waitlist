import Link from 'next/link'
import { LiveRefresh } from '@/components/admin/live-refresh'
import { ago, PageHeader, Stat, Table, Td } from '@/components/admin/ui'
import {
  conversion,
  emptyProductStats,
  EVENT_LABELS,
  eventCount,
  ONBOARDING_STEPS,
  type ProductEventName,
  type ProductStats,
} from '@/lib/analytics/events'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

const RANGES = [
  { id: '24h', label: '24 hours', ms: 864e5 },
  { id: '7d', label: '7 days', ms: 7 * 864e5 },
  { id: '30d', label: '30 days', ms: 30 * 864e5 },
  { id: 'all', label: 'All time', ms: null },
] as const

type RangeId = (typeof RANGES)[number]['id']

function rangeSince(id: RangeId): string {
  const spec = RANGES.find((r) => r.id === id) ?? RANGES[1]
  if (!spec.ms) return '1970-01-01T00:00:00.000Z'
  return new Date(Date.now() - spec.ms).toISOString()
}

export default async function TrackingPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const params = await searchParams
  const requested = Array.isArray(params.range) ? params.range[0] : params.range
  const range: RangeId = requested === '24h' || requested === '30d' || requested === 'all' ? requested : '7d'
  const db = createServiceClient()
  const since = rangeSince(range)
  const [{ data: raw }, { data: recent }, { data: profiles }, { data: candidates }] = await Promise.all([
    db.rpc('product_stats', { p_since: since }),
    db
      .from('product_events')
      .select('id, name, user_id, properties, created_at, profiles!inner(email, full_name, exclude_from_tracking)')
      .eq('profiles.exclude_from_tracking', false)
      .order('created_at', { ascending: false })
      .limit(40),
    db
      .from('profiles')
      .select('id, email, full_name, created_at')
      .eq('exclude_from_tracking', false)
      .gte('created_at', since)
      .order('created_at', { ascending: false }),
    db.from('candidates').select('id, user_id, parse_status, resume_path, onboarding_completed_at, last_matched_at'),
  ])
  const stats = (raw ?? emptyProductStats()) as unknown as ProductStats
  const apply = eventCount(stats, 'apply_cta_clicked')
  const sessions = eventCount(stats, 'session_started')
  const emails = eventCount(stats, 'email_sent')
  const stepRows = stats.onboarding_steps ?? []
  const stepUsers = new Map(stepRows.map((s) => [s.step, s.users]))
  const showSteps = stepRows.length > 0
  const alertEmails = Math.max(0, emails.n - stats.digests)
  const byUser = new Map((candidates ?? []).map((c) => [c.user_id, c]))
  const candidateIds = (candidates ?? []).map((c) => c.id)
  const { data: matchRows } = candidateIds.length
    ? await db.from('matches').select('candidate_id').in('candidate_id', candidateIds).neq('verdict', 'skip').limit(20000)
    : { data: [] as { candidate_id: string }[] }
  const matchCount = (matchRows ?? []).reduce<Record<string, number>>((acc, m) => ((acc[m.candidate_id] = (acc[m.candidate_id] ?? 0) + 1), acc), {})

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
      <PageHeader title="Tracking" description="Candidate funnel: signup through matches, apply clicks, emails and return visits.">
        <div className="flex flex-wrap items-center gap-3">
          <nav className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-sm">
            {RANGES.map((r) => (
              <Link
                key={r.id}
                href={r.id === '7d' ? '/admin/tracking' : `/admin/tracking?range=${r.id}`}
                className={`rounded-md px-2.5 py-1 ${range === r.id ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {r.label}
              </Link>
            ))}
          </nav>
          <LiveRefresh seconds={15} />
        </div>
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts created" value={stats.accounts} hint={`${stats.accounts_total} all time`} href="/admin/users" />
        <Stat
          label="Onboarded"
          value={stats.onboarded}
          hint={`${conversion(stats.onboarded, stats.accounts)} of new accounts · ${stats.started} started`}
          href="/admin/users"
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
        />
        <Stat label="Apply CTAs" value={apply.n} hint={apply.users ? `${apply.users} people · ${stats.marked_applied} marked applied` : 'View & apply clicks'} />
        <Stat label="Sessions" value={sessions.n} hint={sessions.users ? `${sessions.users} people` : 'Signed-in app visits'} />
        <Stat
          label="Emails sent"
          value={Math.max(emails.n, stats.digests)}
          hint={`${stats.digests} weekly digest${alertEmails ? ` · ${alertEmails} alerts` : ''}`}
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

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">People</h2>
      <Table head={['Person', 'Onboarding', 'Resume', 'Matches', 'Last matched', 'Joined']} empty="No accounts in this range.">
        {(profiles ?? []).map((p) => {
          const c = byUser.get(p.id)
          const resume = c?.resume_path ? c.parse_status : c?.onboarding_completed_at ? 'skipped' : null
          return (
            <tr key={p.id}>
              <Td>
                <div className="font-medium">{p.full_name || '—'}</div>
                <div className="text-xs text-slate-500">{p.email}</div>
              </Td>
              <Td>
                {c?.onboarding_completed_at ? (
                  <span className="text-emerald-700">done {ago(c.onboarding_completed_at)}</span>
                ) : c ? (
                  <span className="text-amber-700">started</span>
                ) : (
                  <span className="text-slate-400">never opened the app</span>
                )}
              </Td>
              <Td>{resume === 'skipped' ? <span className="text-slate-500">skipped</span> : resume ? resume : '—'}</Td>
              <Td className="tabular-nums">{c ? matchCount[c.id] ?? 0 : ''}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c?.last_matched_at)}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(p.created_at)}</Td>
            </tr>
          )
        })}
      </Table>

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Onboarding steps</h2>
      <Table head={['Step', 'People', 'Of started']} empty="Step-level tracking started 2 Dec. People who finished earlier still count as onboarded above.">
        {showSteps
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

      <h2 className="mt-10 mb-3 text-sm font-semibold text-slate-700">Recent activity</h2>
      <Table head={['Event', 'Person', 'Detail', 'When']} empty="No events recorded yet.">
        {(recent ?? []).map((row) => {
          const name = row.name as ProductEventName
          const person = row.profiles as { email: string; full_name: string | null } | null
          const props = (row.properties ?? {}) as Record<string, unknown>
          const detail = eventDetail(name, props)
          return (
            <tr key={row.id}>
              <Td className="font-medium">{EVENT_LABELS[name] ?? row.name}</Td>
              <Td>
                <div className="font-medium">{person?.full_name || '—'}</div>
                <div className="text-xs text-slate-500">{person?.email}</div>
              </Td>
              <Td className="text-slate-600">{detail}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(row.created_at)}</Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}

function eventDetail(name: ProductEventName | string, props: Record<string, unknown>): string {
  if (name === 'onboarding_step' && typeof props.step === 'string') {
    return ONBOARDING_STEPS.find((s) => s.id === props.step)?.label ?? props.step
  }
  if (name === 'jobs_matched') {
    const inserted = Number(props.inserted ?? 0)
    const strong = Number(props.strong ?? 0)
    return `${inserted} new${strong ? ` · ${strong} strong` : ''}${typeof props.reason === 'string' ? ` · ${props.reason}` : ''}`
  }
  if (name === 'email_sent') {
    const kind = props.kind === 'alert' ? 'Match alert' : 'Weekly digest'
    const items = Number(props.items ?? 0)
    return `${kind}${items ? ` · ${items} roles` : ''}`
  }
  if (name === 'apply_cta_clicked' && typeof props.company === 'string') return props.company
  if (name === 'matches_checked') {
    const unseen = Number(props.unseen ?? 0)
    return props.returning ? (unseen ? `${unseen} new since last look` : 'Returned') : 'First look'
  }
  if (name === 'account_created' && typeof props.method === 'string') return props.method
  if (name === 'resume_skipped') return 'Skipped upload'
  return ''
}
