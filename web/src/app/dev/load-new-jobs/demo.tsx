'use client'

import { useCallback, useRef, useState } from 'react'
import { LoadNewJobs } from '@/components/app/load-new-jobs'
import { MatchCard, type MatchCardData } from '@/components/app/match-card'
import { MatchDetail } from '@/components/app/match-detail'
import { useArrivals } from '@/components/app/use-arrivals'

type Outcome = 'finds' | 'nothing' | 'slow' | 'fails' | 'broke' | 'stuck'

const OUTCOMES: Array<{ id: Outcome; label: string; hint: string }> = [
  { id: 'finds', label: 'Finds new jobs', hint: 'Finishes after 6s with 3 new matches' },
  { id: 'nothing', label: 'Nothing new', hint: 'Finishes after 4s with no new matches' },
  { id: 'slow', label: 'Slow run', hint: 'Finishes after 20s' },
  { id: 'fails', label: 'Fails to start', hint: 'The request itself fails' },
  { id: 'broke', label: 'Run fails', hint: 'Starts fine, then the run dies after 8s (out of retries)' },
  { id: 'stuck', label: 'Never finishes', hint: 'Gives up after 15s (3 minutes for real)' },
]

const make = (id: string, title: string, company: string, score: number, why: string, isNew = false): MatchCardData => ({
  id,
  score,
  verdict: score >= 80 ? 'strong' : 'stretch',
  state: 'new',
  why,
  strengths: ['Your last three roles are in this space', 'Level and location both fit'],
  stretches: [],
  interviewLikelihood: score >= 80 ? 'high' : 'medium',
  isNew,
  workplace: 'remote',
  postedMs: null,
  salaryValue: null,
  job: {
    title,
    company,
    logoUrl: null,
    location: 'Remote, Singapore',
    workplace: 'remote',
    seniority: 'senior',
    employmentType: 'full_time',
    salary: null,
    postedAgo: isNew ? 'today' : '3d ago',
    applyUrl: '#',
    closed: false,
    description: 'Demo listing. The real page shows the posting text here.',
    skills: ['TypeScript', 'React', 'Design systems'],
  },
})

const EXISTING = [
  make('a', 'Staff Frontend Engineer', 'Vercel', 88, 'Strong match for your frontend and design-systems work.'),
  make('b', 'Senior Product Engineer', 'Supabase', 84, 'Product-minded engineering, remote friendly.'),
  make('c', 'Frontend Lead', 'Notion', 76, 'A step up in scope, but close to what you have done.'),
]

const ROLES: Array<[title: string, company: string, score: number, why: string]> = [
  ['Senior Product Designer', 'Linear', 92, 'Top of your list: design systems at a small, fast team.'],
  ['Design Engineer', 'Stripe', 86, 'Sits between design and frontend, which is your sweet spot.'],
  ['Frontend Engineer', 'Figma', 79, 'Good fit on skills; the location is a stretch.'],
  ['Principal Engineer', 'Shopify', 90, 'A senior IC track with a design-systems focus.'],
  ['Product Designer', 'Airbnb', 85, 'Close to your recent work, with a bigger team.'],
  ['UI Engineer', 'Framer', 77, 'Strong on craft; a little junior for you.'],
]

/** Three roles per run, and a different three each time, so loading twice never repeats a job (or a key). */
const arrivalsFor = (batch: number) =>
  [0, 1, 2].map((i) => {
    const [title, company, score, why] = ROLES[(batch * 3 + i) % ROLES.length]
    return make(`n${batch}-${i}`, title, company, score, why, true)
  })

function Demo({ outcome, startEmpty }: { outcome: Outcome; startEmpty: boolean }) {
  const [matches, setMatches] = useState<MatchCardData[]>(startEmpty ? [] : EXISTING)
  const [lastMatchedAt, setLastMatchedAt] = useState<string | null>(() => new Date(Date.now() - 3 * 3600_000).toISOString())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reading, setReading] = useState(false)
  // What the server would hold: a finished run only shows up on the page at its next poll, like the real thing.
  const ready = useRef<{ add: MatchCardData[] } | null>(null)
  const batches = useRef(0)
  const startedAt = useRef(0)

  const start = useCallback(async () => {
    if (outcome === 'fails') return { ok: false, message: 'We could not start looking. Try again in a moment.' }
    startedAt.current = Date.now()
    if (outcome !== 'stuck' && outcome !== 'broke') {
      const ms = outcome === 'slow' ? 20_000 : outcome === 'nothing' ? 4000 : 6000
      setTimeout(() => {
        ready.current = { add: outcome === 'nothing' ? [] : arrivalsFor(batches.current++) }
      }, ms)
    }
    return { ok: true, message: 'Looking for new jobs', runId: 'demo-run' }
  }, [outcome])

  // What Trigger would say about the run: only the failing scenario ever reports anything but "running".
  const check = useCallback(async () => (outcome === 'broke' && Date.now() - startedAt.current > 8000 ? ('failed' as const) : ('running' as const)), [outcome])

  const poll = useCallback(() => {
    const done = ready.current
    if (!done) return
    ready.current = null
    setMatches((curr) => [...curr, ...done.add].sort((a, b) => b.score - a.score))
    setLastMatchedAt(new Date().toISOString())
  }, [])

  const { arrivals, list, onMove } = useArrivals(matches.map((m) => m.id), 'demo')
  const unseen = matches.filter((m) => m.isNew).length
  const selected = matches.find((m) => m.id === selectedId) ?? matches[0] ?? null
  const loadNew = <LoadNewJobs lastMatchedAt={lastMatchedAt} count={matches.length} start={start} checkRun={check} refresh={poll} giveUpMs={15_000} />

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-5">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-hunt text-2xl font-bold text-black sm:text-3xl">Your matches</h1>
          <p className="mt-1 text-gray-600">
            {unseen > 0 ? `${unseen} new ${unseen === 1 ? 'role' : 'roles'} since you last looked.` : 'Strong fits first, then a few worth stretching for.'}
          </p>
        </div>
        <div className="flex gap-1 rounded-full bg-gray-100 p-1 text-sm">
          <span className="rounded-full bg-white px-3.5 py-1.5 font-medium text-gray-900 shadow-sm">
            For you
            {unseen > 0 && <span className="ml-1.5 inline-flex min-w-5 justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-white">{unseen}</span>}
          </span>
          <span className="px-3.5 py-1.5 text-gray-600">Saved</span>
          <span className="px-3.5 py-1.5 text-gray-600">Applied</span>
        </div>
      </div>

      {matches.length === 0 ? (
        <div className="fade-up rounded-2xl border border-gray-200 bg-white px-6 py-8 text-center sm:py-10">
          <div className="mx-auto max-w-sm">
            <h2 className="font-hunt text-xl font-bold">No strong fits right now</h2>
            <p className="mt-1.5 text-sm text-gray-600">New jobs arrive daily. Load them to see what fits.</p>
            <div className="mx-auto mt-5 max-w-sm text-left">{loadNew}</div>
          </div>
        </div>
      ) : (
        <div className="lg:grid lg:grid-cols-[minmax(17.5rem,22rem)_minmax(0,1fr)] lg:gap-4">
          <div className={reading ? 'hidden lg:block' : undefined}>
            <div className="mb-2">{loadNew}</div>
            <div ref={list} onPointerMove={onMove} role="listbox" aria-label="Matches" className="group/list space-y-2">
              {matches.map((m, i) => (
                <MatchCard
                  key={m.id}
                  match={m}
                  index={i}
                  selected={m.id === selected?.id}
                  state="new"
                  arrival={arrivals.get(m.id)}
                  onSelect={() => {
                    setSelectedId(i === 0 ? null : m.id)
                    setReading(true)
                  }}
                />
              ))}
            </div>
          </div>
          <div className={reading ? undefined : 'hidden lg:block'}>
            {selected && <MatchDetail match={selected} state="new" pending={false} onMove={() => {}} onBack={() => setReading(false)} />}
          </div>
        </div>
      )}
    </div>
  )
}

/** The card remembers its last run in this tab; the demo starts from a clean slate every time. */
function forgetRun() {
  try {
    sessionStorage.removeItem('hunt.load_new_jobs')
  } catch {
    // Not in a browser, or storage is off.
  }
}

export function LoadNewJobsDemo() {
  useState(forgetRun)
  const [outcome, setOutcome] = useState<Outcome>('finds')
  const [startEmpty, setStartEmpty] = useState(false)
  const [run, setRun] = useState(0)
  const reset = () => {
    forgetRun()
    setRun((r) => r + 1)
  }
  const hint = OUTCOMES.find((o) => o.id === outcome)?.hint

  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <div className="border-b border-gray-200/70 bg-white px-4 py-3 text-sm text-gray-500">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
          <span className="font-semibold text-gray-900">Demo</span>
          <label className="flex items-center gap-2">
            When clicked:
            <select
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value as Outcome)
                reset()
              }}
              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-gray-900"
            >
              {OUTCOMES.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={startEmpty}
              onChange={(e) => {
                setStartEmpty(e.target.checked)
                reset()
              }}
            />
            Start with no matches
          </label>
          <span className="text-gray-400">{hint}</span>
          <button type="button" onClick={() => reset()} className="ml-auto rounded-full border border-gray-300 px-3 py-1 text-gray-700 hover:bg-gray-50">
            Reset
          </button>
        </div>
      </div>
      <Demo key={run} outcome={outcome} startEmpty={startEmpty} />
    </div>
  )
}
