import Link from 'next/link'
import { ago, Table, Td } from '@/components/admin/ui'
import { prettyMeta } from '@/components/admin/breakdown'
import { latestByUser } from '@/lib/analytics/breakdown'
import { loadTrackedEvents } from '@/lib/analytics/load'
import { parseRange, rangeSince } from '@/lib/analytics/range'
import { countryLabel } from '@/lib/candidate/countries'
import { createServiceClient } from '@/lib/supabase/service'

export const dynamic = 'force-dynamic'

function place(props: Record<string, unknown>): string {
  const country = typeof props.country === 'string' ? countryLabel(props.country) ?? props.country : null
  const city = typeof props.city === 'string' ? props.city : null
  return [city, country].filter(Boolean).join(', ')
}

export default async function TrackingPeoplePage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range)
  const db = createServiceClient()
  const since = rangeSince(range)
  const [{ data: profiles }, { data: candidates }, events] = await Promise.all([
    db
      .from('profiles')
      .select('id, email, full_name, created_at')
      .eq('exclude_from_tracking', false)
      .gte('created_at', since)
      .order('created_at', { ascending: false }),
    db.from('candidates').select('id, user_id, parse_status, resume_path, onboarding_completed_at, last_matched_at'),
    loadTrackedEvents(db, since),
  ])
  const byUser = new Map((candidates ?? []).map((c) => [c.user_id, c]))
  const lastEvent = latestByUser(events)
  const ids = (candidates ?? []).map((c) => c.id)
  const { data: matchRows } = ids.length
    ? await db.from('matches').select('candidate_id').in('candidate_id', ids).neq('verdict', 'skip').limit(20000)
    : { data: [] as { candidate_id: string }[] }
  const matchCount = (matchRows ?? []).reduce<Record<string, number>>((acc, m) => ((acc[m.candidate_id] = (acc[m.candidate_id] ?? 0) + 1), acc), {})

  return (
    <Table head={['Person', 'Onboarding', 'Resume', 'Device', 'Place', 'Matches', 'Last matched', 'Joined']} empty="No accounts in this range.">
      {(profiles ?? []).map((p) => {
        const c = byUser.get(p.id)
        const resume = c?.resume_path ? c.parse_status : c?.onboarding_completed_at ? 'skipped' : null
        const meta = lastEvent.get(p.id)?.properties ?? {}
        const device = typeof meta.device === 'string' ? prettyMeta(meta.device) : null
        const os = typeof meta.os === 'string' ? meta.os : null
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
            <Td className="text-slate-600">{device ? `${device}${os ? ` · ${os}` : ''}` : '—'}</Td>
            <Td className="text-slate-600">{place(meta) || '—'}</Td>
            <Td className="tabular-nums">
              {c ? (
                <Link href={`/admin/tracking/matches?user=${p.id}&range=all`} className="hover:underline">
                  {matchCount[c.id] ?? 0}
                </Link>
              ) : (
                ''
              )}
            </Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(c?.last_matched_at)}</Td>
            <Td className="whitespace-nowrap text-slate-500">{ago(p.created_at)}</Td>
          </tr>
        )
      })}
    </Table>
  )
}
