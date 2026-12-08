import Link from 'next/link'
import { cookies } from 'next/headers'
import { after } from 'next/server'
import { MatchBoard, type MatchTab } from '@/components/app/match-board'
import { TrackOnce } from '@/components/app/track-once'
import type { MatchCardData } from '@/components/app/match-card'
import { AddEmployer } from '@/components/app/add-employer'
import { LoadNewJobs } from '@/components/app/load-new-jobs'
import { MatchAlertButton } from '@/components/app/match-alert-button'
import { MatchStatus } from '@/components/app/match-status'
import { MatchProgressView } from '@/components/app/match-progress'
import { ThinProfileNotice } from '@/components/app/thin-profile-notice'
import { PageExit } from '@/components/motion/page-transition'
import { requireUser } from '@/lib/auth'
import { FREE_MATCH_LIMIT, hasFullAccess } from '@/lib/billing/stripe'
import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { requireOnboardedCandidate } from '@/lib/candidate/server'
import { isThinProfile } from '@/lib/match/fit'
import { loadSubmissions } from '@/lib/candidate/submissions-server'
import { onActualMatchesShown } from '@/lib/digest/match-feedback-send'
import { formatSalary, getRates } from '@/lib/currency'
import { emptyReasons } from '@/lib/match/empty-reasons'
import { currentProgress } from '@/lib/match/progress'
import { htmlToText } from '@/lib/engine/text'
import { logoFor } from '@/lib/live/brands'
import { NEW_MATCHES_COOKIE, parseMatchQuery, parseNewMatchIds, parseSelectedMatch, postedMs, salarySortValue } from '@/lib/match/list'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import { createServiceClient } from '@/lib/supabase/service'
import { dispatchMatch, runInline } from '@/lib/trigger/dispatch'

const TABS = [
  { id: 'new', label: 'For you' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'dismissed', label: 'Dismissed' },
] as const

// "Try again" on a stuck first run matches in the background, which can take a while.
export const maxDuration = 120

/** First matches normally take under a minute. The worker is allowed 5 minutes, plus retries, so don't call it dead at 3. */
const MATCH_STALE_MS = 360_000
const isMatchStale = (completedAt: string | null) => !!completedAt && Date.now() - new Date(completedAt).getTime() > MATCH_STALE_MS

function ago(iso: string | null): string | null {
  if (!iso) return null
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : days < 30 ? `${days}d ago` : null
}

function listingText(raw: string | null): string | null {
  if (!raw?.trim()) return null
  if (/<[a-z][\s\S]*>/i.test(raw) || /&lt;\/?[a-z]/i.test(raw)) return htmlToText(raw)
  return raw.trim()
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

export default async function MatchesPage({ searchParams }: PageProps<'/app/matches'>) {
  const params = await searchParams
  const tab: MatchTab = TABS.some((t) => t.id === params.tab) ? (params.tab as MatchTab) : 'new'
  const query = parseMatchQuery(params)
  const welcome = !!one(params.welcome)
  const user = await requireUser('/app/matches')
  const db = createServiceClient()
  // Billing only needs the user id, so it runs alongside the candidate read and the matches query instead of before them.
  const fullPromise = hasFullAccess(db, user.id)
  const candidate = await requireOnboardedCandidate(user)
  const prefs = readPreferences(candidate.preferences, readProfile(candidate.parsed_profile))
  const currency = prefs.salaryCurrency
  const [rates, jar] = await Promise.all([getRates(), cookies()])
  const rememberedNew = parseNewMatchIds(jar.get(NEW_MATCHES_COOKIE)?.value)

  let q = db
    .from('matches')
    .select(
      'id, score, verdict, state, explanation, shown_at, created_at, jobs(title, url, apply_url, location_raw, workplace, seniority, employment_type, skills, description, salary_min, salary_max, salary_currency, posted_at, first_seen_at, status, companies(name, domain, logo_url))',
    )
    .eq('candidate_id', candidate.id)
    .eq('state', tab)
    .order('score', { ascending: false })
    .limit(120)
  if (tab === 'new') q = q.in('verdict', visibleVerdicts(prefs.strictness))
  const [{ data: rows, error }, { data: counts }, full] = await Promise.all([
    q,
    db.from('matches').select('state').eq('candidate_id', candidate.id).neq('verdict', 'skip').in('state', ['saved', 'applied']),
    fullPromise,
  ])
  if (error) throw error

  const available = (rows ?? []).filter((m) => m.jobs && (tab !== 'new' || m.jobs.status !== 'closed'))
  const lockedCount = !full && tab === 'new' ? Math.max(0, available.length - FREE_MATCH_LIMIT) : 0
  const matches: MatchCardData[] = available
    .slice(0, lockedCount ? FREE_MATCH_LIMIT : undefined)
    .map((m) => {
      const e = (m.explanation ?? {}) as Partial<Explanation>
      const j = m.jobs!
      const unseen = !m.shown_at
      return {
        id: m.id,
        score: m.score,
        verdict: m.verdict,
        state: m.state as MatchCardData['state'],
        why: e.why ?? '',
        strengths: e.strengths ?? [],
        stretches: e.stretches ?? [],
        interviewLikelihood: e.interviewLikelihood ?? null,
        // First landing after onboarding would otherwise badge every card. Returning visits, and anything
        // remembered in this session after we mark it shown, still get New.
        isNew: !welcome && (unseen || rememberedNew.has(m.id)),
        workplace: j.workplace,
        postedMs: postedMs(j.posted_at, j.first_seen_at, m.created_at),
        salaryValue: salarySortValue(j.salary_min, j.salary_max, j.salary_currency, currency, rates),
        job: {
          title: j.title,
          company: j.companies?.name ?? '',
          logoUrl: j.companies?.domain ? logoFor(j.companies.domain, j.companies.logo_url) : (j.companies?.logo_url ?? null),
          location: j.location_raw,
          workplace: j.workplace,
          seniority: j.seniority,
          salary: formatSalary(j.salary_min, j.salary_max, j.salary_currency, currency, rates),
          postedAgo: ago(j.posted_at ?? j.first_seen_at),
          applyUrl: j.apply_url ?? j.url,
          closed: j.status === 'closed',
          description: listingText(j.description),
          skills: j.skills ?? [],
          employmentType: j.employment_type,
        },
      }
    })

  const requested = parseSelectedMatch(params)
  const initialSelectedId = requested && matches.some((m) => m.id === requested) ? requested : null

  const shownIds = new Set(matches.map((m) => m.id))
  const unseen = (rows ?? []).filter((m) => !m.shown_at && shownIds.has(m.id)).map((m) => m.id)
  if (unseen.length) {
    after(async () => {
      await db.from('matches').update({ shown_at: new Date().toISOString() }).in('id', unseen)
    })
  }

  const count = (s: string) => (counts ?? []).filter((c) => c.state === s).length
  const unseenCount = matches.filter((m) => m.isNew).length
  const stillMatching = tab === 'new' && !matches.length && !candidate.last_matched_at
  // The clock starts at the last save (onboarding or a profile edit), which is when matching was last asked for.
  const matchStalled = isMatchStale(candidate.updated_at)

  // If onboarding's enqueue was lost, this page starts the run. Idempotent on Trigger, so polling can't stack jobs.
  // Inline matching is too slow to kick off on every refresh; wait until the first attempt is clearly dead.
  if (stillMatching && (!runInline() || matchStalled)) {
    after(async () => {
      if (matchStalled) await db.from('candidates').update({ last_matched_at: null }).eq('id', candidate.id)
      await dispatchMatch(candidate.id, { reason: 'onboarding', force: matchStalled }).catch((err) =>
        console.error('matches page kickoff failed', { candidateId: candidate.id, err }),
      )
    })
  }

  const reasons = tab === 'new' ? emptyReasons(prefs) : []
  // Only the empty state offers the alert, so only read whether it is already on when that is what is showing.
  const showAlert = tab === 'new' && !stillMatching && !matches.length
  const alertOn = showAlert
    ? ((await db.from('candidates').select('notify_when_matches').eq('id', candidate.id).maybeSingle()).data?.notify_when_matches ?? true)
    : false

  // Someone whose target company isn't in the list can add it; only the empty "for you" view offers the form in full.
  const employers = tab === 'new' && !stillMatching && !matches.length ? await loadSubmissions(user.id) : null

  const subtitle =
    tab === 'new'
      ? unseenCount > 0 && !welcome
        ? `${unseenCount} new ${unseenCount === 1 ? 'role' : 'roles'} since you last looked.`
        : prefs.strictness === 'strict'
          ? 'Only roles you are clearly qualified for.'
          : 'Strong fits first, then a few worth stretching for.'
      : TABS.find((t) => t.id === tab)?.label

  // First run: narrate what the matcher is doing for this person instead of a skeleton of cards that are not there yet.
  if (stillMatching && !matchStalled) {
    // Best effort: without the table or a row the screen simply starts at its first step.
    const { data: run } = await db.from('match_progress').select('progress, updated_at').eq('candidate_id', candidate.id).maybeSingle()
    return (
      <PageExit>
        <div>
          <TrackOnce
            name="matches_checked"
            onceKey="hunt.matches_checked"
            properties={{ returning: !welcome, unseen: unseenCount }}
          />
          <MatchProgressView progress={currentProgress(run)} />
        </div>
      </PageExit>
    )
  }

  // Real job cards, not the matching skeleton: start the five-minute founder check-in from this moment.
  if (matches.length > 0) {
    after(() =>
      onActualMatchesShown(db, candidate.id).catch((err) =>
        console.error('match feedback schedule failed', { candidateId: candidate.id, err }),
      ),
    )
  }

  return (
    <PageExit>
    <div>
      <TrackOnce
        name="matches_checked"
        onceKey="hunt.matches_checked"
        properties={{ returning: !welcome, unseen: unseenCount }}
      />
      <MatchBoard
        heading={
          <div>
            <h1 className="font-hunt text-2xl font-bold text-black sm:text-3xl">{welcome ? "You're in." : 'Your matches'}</h1>
            <p className="mt-1 text-gray-600">{subtitle}</p>
            {tab === 'new' && isThinProfile(readProfile(candidate.parsed_profile) ?? { experience: [], skills: [] }, prefs) && <ThinProfileNotice />}
          </div>
        }
        tab={tab}
        initialQuery={query}
        initialSelectedId={initialSelectedId}
        matches={matches}
        lockedCount={lockedCount}
        counts={{ saved: count('saved'), applied: count('applied') }}
        unseenCount={unseenCount}
        stillMatching={stillMatching ? <MatchStatus stalled={matchStalled} /> : null}
        loadNew={tab === 'new' ? <LoadNewJobs lastMatchedAt={candidate.last_matched_at} count={available.length} /> : null}
        empty={
          <div className="fade-up rounded-2xl border border-gray-200 bg-white px-6 py-8 text-center sm:py-10">
            <div className="mx-auto max-w-sm">
              <h2 className="font-hunt text-xl font-bold">{tab === 'new' ? 'No strong fits right now' : 'Nothing here yet'}</h2>
              <p className="mt-1.5 text-sm text-gray-600">
                {tab !== 'new'
                  ? 'Matches you mark will show up here.'
                  : reasons.length
                    ? 'Your preferences are narrowing things down.'
                    : 'New jobs arrive daily. Load them to see what fits.'}
              </p>
              {tab === 'new' && <LoadNewJobs lastMatchedAt={candidate.last_matched_at} count={available.length} className="mx-auto mt-5 max-w-sm text-left" />}
              {reasons.length > 0 && (
                <ul className="mt-5 space-y-2 text-left">
                  {reasons.map((r, i) => (
                    <li key={r.problem} style={{ '--i': i } as React.CSSProperties} className="fade-up rounded-xl border border-orange-100 bg-orange-50/60 px-4 py-3">
                      <p className="text-sm font-medium text-gray-900">{r.problem}</p>
                      <p className="mt-0.5 text-sm text-gray-600">{r.fix}</p>
                    </li>
                  ))}
                </ul>
              )}
              {tab === 'new' && (
                <div className="mt-6 flex flex-wrap items-start justify-center gap-3">
                  <Link
                    href="/app/profile"
                    className="inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-white transition-[background-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:bg-orange-600 active:scale-95"
                  >
                    Edit preferences
                  </Link>
                  <MatchAlertButton initial={alertOn} />
                </div>
              )}
              {employers && (
                <div className="mt-8 border-t border-gray-100 pt-6 text-left">
                  <h3 className="mb-2 font-hunt text-base font-bold">Missing a company you&apos;d love to work for?</h3>
                  <AddEmployer compact submissions={employers.submissions} left={employers.left} now={employers.now} />
                </div>
              )}
            </div>
          </div>
        }
      />
    </div>
    </PageExit>
  )
}
