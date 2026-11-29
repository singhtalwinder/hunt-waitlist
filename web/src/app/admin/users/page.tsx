import { ActionForm } from '@/components/admin/action-form'
import { ago, PageHeader, Pill, Table, Td } from '@/components/admin/ui'
import { createServiceClient } from '@/lib/supabase/service'
import { setRole } from '../actions'

export default async function UsersPage() {
  const db = createServiceClient()
  const [{ data: profiles, count }, { data: candidates }, { data: subs }] = await Promise.all([
    db.from('profiles').select('id, email, full_name, role, created_at', { count: 'exact' }).order('created_at', { ascending: false }).limit(300),
    db.from('candidates').select('id, user_id, parse_status, onboarding_completed_at, last_matched_at, last_digest_at, email_frequency'),
    db.from('subscriptions').select('user_id, status'),
  ])
  const candidateByUser = new Map((candidates ?? []).map((c) => [c.user_id, c]))
  const subByUser = new Map((subs ?? []).map((s) => [s.user_id, s.status]))
  const ids = (candidates ?? []).map((c) => c.id)
  const { data: matchRows } = ids.length
    ? await db.from('matches').select('candidate_id, verdict').in('candidate_id', ids).neq('verdict', 'skip').limit(20000)
    : { data: [] as { candidate_id: string; verdict: string }[] }
  const matchCount = (matchRows ?? []).reduce<Record<string, number>>((acc, m) => ((acc[m.candidate_id] = (acc[m.candidate_id] ?? 0) + 1), acc), {})

  return (
    <>
      <PageHeader title="Users" description={`${count ?? 0} accounts.`} />
      <Table head={['User', 'Onboarding', 'Resume', 'Matches', 'Last matched', 'Digest', 'Plan', 'Role', 'Joined']} empty="No accounts yet.">
        {(profiles ?? []).map((p) => {
          const c = candidateByUser.get(p.id)
          return (
            <tr key={p.id}>
              <Td>
                <div className="font-medium">{p.full_name || '—'}</div>
                <div className="text-xs text-slate-500">{p.email}</div>
              </Td>
              <Td>{c?.onboarding_completed_at ? <span className="text-emerald-700">done</span> : <span className="text-slate-400">not yet</span>}</Td>
              <Td>
                <Pill value={c?.parse_status === 'none' ? null : c?.parse_status} />
              </Td>
              <Td className="tabular-nums">{c ? matchCount[c.id] ?? 0 : ''}</Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(c?.last_matched_at)}</Td>
              <Td className="whitespace-nowrap text-slate-500">{c?.email_frequency === 'off' ? 'off' : ago(c?.last_digest_at)}</Td>
              <Td>{subByUser.get(p.id) ?? <span className="text-slate-400">free</span>}</Td>
              <Td>
                <ActionForm
                  action={setRole}
                  fields={{ userId: p.id, role: p.role === 'admin' ? 'user' : 'admin' }}
                  label={p.role === 'admin' ? 'Admin ✓' : 'Make admin'}
                  variant="ghost"
                  confirm={p.role === 'admin' ? 'Remove admin access?' : 'Give this user admin access?'}
                />
              </Td>
              <Td className="whitespace-nowrap text-slate-500">{ago(p.created_at)}</Td>
            </tr>
          )
        })}
      </Table>
    </>
  )
}
