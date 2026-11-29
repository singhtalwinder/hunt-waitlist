import Link from 'next/link'
import { after } from 'next/server'
import { MatchCard, type MatchCardData } from '@/components/app/match-card'
import { RefreshPoller } from '@/components/app/refresh-poller'
import { requireUser } from '@/lib/auth'
import { FREE_MATCH_LIMIT, hasFullAccess } from '@/lib/billing/stripe'
import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import { createServiceClient } from '@/lib/supabase/service'
import { cn } from '@/lib/utils'

const TABS = [
  { id: 'new', label: 'For you' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'dismissed', label: 'Dismissed' },
] as const
type Tab = (typeof TABS)[number]['id']

function ago(iso: string | null): string | null {
  if (!iso) return null
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days}d ago` : null
}

function salary(min: number | null, max: number | null, currency: string | null): string | null {
  if (!min && !max) return null
  const sym = currency === 'GBP' ? '£' : currency === 'EUR' ? '€' : currency === 'USD' ? '$' : ''
  const k = (n: number) => `${sym}${Math.round(n / 1000)}k`
  return min && max && min !== max ? `${k(min)}–${k(max)}` : k((max ?? min)!)
}

export default async function MatchesPage({ searchParams }: PageProps<'/app/matches'>) {
  const params = await searchParams
  const tab: Tab = TABS.some((t) => t.id === params.tab) ? (params.tab as Tab) : 'new'
  const user = await requireUser('/app/matches')
  const candidate = await getOrCreateCandidate(user)
  const prefs = readPreferences(candidate.preferences, readProfile(candidate.parsed_profile))
  const db = createServiceClient()
  const full = await hasFullAccess(db, user.id)

  let q = db
    .from('matches')
    .select(
      'id, score, verdict, state, explanation, shown_at, jobs(title, url, apply_url, location_raw, workplace, seniority, salary_min, salary_max, salary_currency, posted_at, first_seen_at, status, companies(name, logo_url))',
    )
    .eq('candidate_id', candidate.id)
    .eq('state', tab)
    .order('score', { ascending: false })
    .limit(60)
  if (tab === 'new') q = q.in('verdict', visibleVerdicts(prefs.strictness))
  const [{ data: rows, error }, { data: counts }] = await Promise.all([
    q,
    db.from('matches').select('state').eq('candidate_id', candidate.id).neq('verdict', 'skip').in('state', ['saved', 'applied']),
  ])
  if (error) throw error

  const available = (rows ?? []).filter((m) => m.jobs && (tab !== 'new' || m.jobs.status !== 'closed'))
  const lockedCount = !full && tab === 'new' ? Math.max(0, available.length - FREE_MATCH_LIMIT) : 0
  const matches: MatchCardData[] = available
    .slice(0, lockedCount ? FREE_MATCH_LIMIT : undefined)
    .map((m) => {
      const e = (m.explanation ?? {}) as Partial<Explanation>
      const j = m.jobs!
      return {
        id: m.id,
        score: m.score,
        verdict: m.verdict,
        state: m.state as MatchCardData['state'],
        why: e.why ?? '',
        strengths: e.strengths ?? [],
        stretches: e.stretches ?? [],
        interviewLikelihood: e.interviewLikelihood ?? null,
        job: {
          title: j.title,
          company: j.companies?.name ?? '',
          logoUrl: j.companies?.logo_url ?? null,
          location: j.location_raw,
          workplace: j.workplace,
          seniority: j.seniority,
          salary: salary(j.salary_min, j.salary_max, j.salary_currency),
          postedAgo: ago(j.posted_at ?? j.first_seen_at),
          applyUrl: j.apply_url ?? j.url,
          closed: j.status === 'closed',
        },
      }
    })

  const shownIds = new Set(matches.map((m) => m.id))
  const unseen = (rows ?? []).filter((m) => !m.shown_at && shownIds.has(m.id)).map((m) => m.id)
  if (unseen.length) {
    after(async () => {
      await db.from('matches').update({ shown_at: new Date().toISOString() }).in('id', unseen)
    })
  }

  const count = (s: string) => (counts ?? []).filter((c) => c.state === s).length
  const stillMatching = tab === 'new' && !matches.length && !candidate.last_matched_at

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-hunt text-2xl font-bold text-black sm:text-3xl">{params.welcome ? "You're in." : 'Your matches'}</h1>
          <p className="mt-1 text-gray-600">
            {tab === 'new'
              ? prefs.strictness === 'strict'
                ? 'Only roles you are clearly qualified for.'
                : 'Strong fits first, then a few worth stretching for.'
              : TABS.find((t) => t.id === tab)?.label}
          </p>
        </div>
        <nav className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-gray-100 p-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={t.id === 'new' ? '/app/matches' : `/app/matches?tab=${t.id}`}
              className={cn('whitespace-nowrap rounded-full px-3 py-1.5 transition-colors sm:px-3.5', tab === t.id ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900')}
            >
              {t.label}
              {(t.id === 'saved' || t.id === 'applied') && count(t.id) > 0 && <span className="ml-1 text-gray-400">{count(t.id)}</span>}
            </Link>
          ))}
        </nav>
      </div>

      {stillMatching ? (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center sm:p-10">
          <RefreshPoller />
          <div className="mx-auto mb-6 size-12 animate-spin rounded-full border-4 border-orange-100 border-t-primary" />
          <h2 className="font-hunt text-xl font-bold">Finding your first matches…</h2>
          <p className="mt-2 text-gray-600">We&apos;re reading through every open role at our companies for you. This takes about a minute.</p>
        </div>
      ) : matches.length ? (
        <div className="space-y-4">
          {matches.map((m) => (
            <MatchCard key={m.id} match={m} />
          ))}
          {lockedCount > 0 && (
            <div className="rounded-2xl border border-orange-200 bg-orange-50 p-6 text-center">
              <p className="font-hunt text-lg font-bold text-gray-900">
                +{lockedCount} more {lockedCount === 1 ? 'match' : 'matches'} for you
              </p>
              <p className="mt-1 text-sm text-gray-600">Upgrade to see every match, with full explanations, every week.</p>
              <Link href="/app/settings" className="mt-4 inline-block rounded-full bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-orange-600">
                See plans
              </Link>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-center sm:p-10">
          <h2 className="font-hunt text-xl font-bold">{tab === 'new' ? 'No strong fits right now' : 'Nothing here yet'}</h2>
          <p className="mx-auto mt-2 max-w-md text-gray-600">
            {tab === 'new' ? (
              <>
                We only show roles we think you&apos;d genuinely get. New jobs come in every day and we check them all for you nightly. You can also{' '}
                <Link href="/app/profile" className="text-primary hover:underline">
                  widen your preferences
                </Link>
                .
              </>
            ) : (
              'Matches you mark will show up here.'
            )}
          </p>
        </div>
      )}
    </div>
  )
}
