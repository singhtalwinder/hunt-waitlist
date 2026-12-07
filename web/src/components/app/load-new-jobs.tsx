'use client'

import { useRouter } from 'next/navigation'
import { ArrowRight, Check, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, useTransition } from 'react'
import { loadNewJobs, loadNewJobsStatus } from '@/app/app/actions'
import type { MatchRunState } from '@/lib/trigger/dispatch'
import { cn } from '@/lib/utils'

const POLL_MS = 3000
/** A run normally takes well under a minute. After this we stop waiting and say so, instead of spinning forever. */
const GIVE_UP_MS = 180_000
/** How long a run is remembered across a reload, or when the empty state turns into the list (which is a new card). */
const REMEMBER_MS = 30 * 60_000
const REMEMBER_KEY = 'hunt.load_new_jobs'

/** The last run this tab started: what the list looked like before it, and, once seen, how it ended. */
interface Run {
  baseStamp: string | null
  baseCount: number
  at: number
  /** The Trigger run, when there is one to ask about (not when matching runs inline). */
  runId?: string
  doneStamp?: string | null
  added?: number
}

type Start = () => Promise<{ ok: boolean; message: string; runId?: string }>

function readRun(): Run | null {
  try {
    const run = JSON.parse(sessionStorage.getItem(REMEMBER_KEY) ?? 'null') as Run | null
    return run && Date.now() - run.at < REMEMBER_MS ? run : null
  } catch {
    return null
  }
}

function writeRun(run: Run) {
  try {
    sessionStorage.setItem(REMEMBER_KEY, JSON.stringify(run))
  } catch {
    // Storage off (private mode): the card just starts fresh next time.
  }
}

/**
 * The first row of the "For you" list. Matching only runs when someone asks (or right before we email them), so this
 * is how a logged-in person pulls in what was posted since they last looked. The page's `last_matched_at` moves when a
 * run finishes (even one that finds nothing), which is how we know to stop waiting; the poll re-renders the page so
 * new matches appear as they land. When it finishes the card turns grey and says so. It stays one size throughout
 * (every line is a single truncated line), so the list underneath never shifts when it is clicked.
 */
export function LoadNewJobs({
  lastMatchedAt,
  count,
  className,
  start: startRun = loadNewJobs,
  checkRun = loadNewJobsStatus,
  refresh,
  giveUpMs = GIVE_UP_MS,
}: {
  lastMatchedAt: string | null
  /** How many matches the list holds now, so the card can say how many a run added. */
  count: number
  className?: string
  /** Starts the run, and asks how it is going. Only the demo page overrides these, so it can show every outcome without a signed-in user. */
  start?: Start
  checkRun?: (runId: string) => Promise<MatchRunState>
  refresh?: () => void
  giveUpMs?: number
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [waiting, setWaiting] = useState(false)
  const [added, setAdded] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const before = useRef<{ lastMatchedAt: string | null; count: number }>({ lastMatchedAt, count })
  const runId = useRef<string | undefined>(undefined)
  // What the poll below should see, since it outlives the render that started it.
  const latest = useRef({ lastMatchedAt, count })
  useEffect(() => {
    latest.current = { lastMatchedAt, count }
  })

  // Picks a run up after mount (not in the initial state, so the server-rendered card and first client render agree). It
  // covers a reload during a run, and the empty state turning into the list, which replaces this card with a new one
  // before the old one sees the run finish.
  useEffect(() => {
    const run = readRun()
    if (!run) return
    if (run.doneStamp !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reading browser storage, which only exists after mount
      if (run.doneStamp === lastMatchedAt) setAdded(run.added ?? 0)
    } else if (lastMatchedAt !== run.baseStamp) {
      const found = Math.max(0, count - run.baseCount)
      writeRun({ ...run, doneStamp: lastMatchedAt, added: found })
      setAdded(found)
    } else if (Date.now() - run.at < giveUpMs) {
      before.current = { lastMatchedAt: run.baseStamp, count: run.baseCount }
      runId.current = run.runId
      setWaiting(true)
    }
    // Only when the card first appears: after that the run finishing is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!waiting) return
    const started = Date.now()
    let stopped = false
    let completedPolls = 0
    const stop = () => {
      stopped = true
      clearInterval(id)
    }
    const tick = async () => {
      if (Date.now() - started > giveUpMs) {
        stop()
        setWaiting(false)
        setError('Still working on it. Check back in a minute.')
        return
      }
      if (refresh) refresh()
      else router.refresh()
      if (!runId.current) return
      // Ask the run itself, so one that has used up its retries says so now instead of at the end of the timer.
      const state = await checkRun(runId.current).catch((): MatchRunState => 'running')
      if (stopped) return
      if (state === 'failed') {
        stop()
        setWaiting(false)
        setError('Something went wrong looking for new jobs. Try again.')
        // It will never finish, so a reload must not go on waiting for it.
        writeRun({ baseStamp: before.current.lastMatchedAt, baseCount: before.current.count, at: 0 })
      } else if (state === 'done' && ++completedPolls >= 2) {
        // Completed without moving "last matched": the person changed their profile mid-run, so the results were dropped.
        // The list has had two refreshes since, so what it holds now is the answer.
        stop()
        const found = Math.max(0, latest.current.count - before.current.count)
        setWaiting(false)
        setAdded(found)
        writeRun({ baseStamp: before.current.lastMatchedAt, baseCount: before.current.count, at: Date.now(), doneStamp: latest.current.lastMatchedAt, added: found })
      }
    }
    const id = setInterval(tick, POLL_MS)
    return stop
  }, [waiting, router, refresh, checkRun, giveUpMs])

  // The run is done once the server reports a newer "last matched" than when we started. The matches are saved before
  // that stamp moves, so by now the list already holds whatever the run found.
  useEffect(() => {
    if (!waiting || lastMatchedAt === before.current.lastMatchedAt) return
    const found = Math.max(0, count - before.current.count)
    setWaiting(false)
    setAdded(found)
    writeRun({ baseStamp: before.current.lastMatchedAt, baseCount: before.current.count, at: Date.now(), doneStamp: lastMatchedAt, added: found })
  }, [lastMatchedAt, count, waiting])

  const click = () =>
    start(async () => {
      setError(null)
      setAdded(null)
      before.current = { lastMatchedAt, count }
      runId.current = undefined
      writeRun({ baseStamp: lastMatchedAt, baseCount: count, at: Date.now() })
      const res = await startRun().catch(() => ({ ok: false, message: 'We could not start looking. Try again in a moment.', runId: undefined }))
      if (res.ok) {
        runId.current = res.runId
        writeRun({ baseStamp: lastMatchedAt, baseCount: count, at: Date.now(), runId: res.runId })
        setWaiting(true)
      } else {
        // It never started, so a reload must not go on waiting for it.
        writeRun({ baseStamp: lastMatchedAt, baseCount: count, at: 0 })
        setError(res.message)
      }
    })

  const busy = pending || waiting
  const done = !busy && added !== null
  const title = busy ? 'Looking for new jobs…' : done ? 'All new jobs loaded' : 'Load new jobs'
  const detail = busy
    ? 'Usually under a minute.'
    : done
      ? added
        ? `${added} new ${added === 1 ? 'job' : 'jobs'} added.`
        : 'Nothing new right now.'
      : 'See roles posted since last time.'

  return (
    <div className={className}>
      <button
        type="button"
        onClick={click}
        disabled={busy}
        aria-busy={busy}
        className={cn(
          'press fade-up group relative flex w-full items-center gap-3 overflow-hidden rounded-xl bg-gray-100 p-3.5 text-left outline-none ring-1 ring-inset transition-[box-shadow,transform,filter,color] duration-500 ease-[var(--ease-out-expo)] focus-visible:ring-2 focus-visible:ring-gray-900 sm:p-4',
          done ? 'text-gray-900 ring-gray-200 hover:bg-gray-200/70' : 'text-white shadow-lg shadow-orange-500/30 ring-white/20',
          busy ? 'cursor-wait brightness-95' : !done && 'hover:-translate-y-0.5 hover:shadow-xl hover:shadow-orange-500/40 active:translate-y-0',
        )}
      >
        {/* The orange sits on top of the grey and fades out when the run is done, since a gradient itself can't be transitioned. */}
        <span
          aria-hidden
          className={cn('pointer-events-none absolute inset-0 bg-gradient-to-br from-orange-500 to-primary transition-opacity duration-500', done ? 'opacity-0' : 'opacity-100')}
        />
        <span aria-hidden className={cn('pointer-events-none absolute -right-8 -top-10 size-28 rounded-full bg-white/15 blur-2xl transition-opacity duration-500', done && 'opacity-0')} />
        <span
          className={cn(
            'relative flex size-10 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset transition-colors duration-500',
            done ? 'bg-white text-green-600 ring-gray-200' : 'bg-white/20 ring-white/25',
          )}
        >
          {done ? (
            <Check key="done" className="pop-in size-[18px]" strokeWidth={3} />
          ) : (
            <RefreshCw className={cn('size-[18px] transition-transform duration-500 group-hover:rotate-180', busy && 'animate-spin group-hover:rotate-0')} strokeWidth={2.25} />
          )}
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="block truncate font-hunt text-base font-bold leading-5">{title}</span>
          <span className={cn('block truncate text-sm leading-5 transition-colors duration-500', done ? 'text-gray-500' : 'text-white/85')}>{detail}</span>
        </span>
        {done ? (
          <span className="relative shrink-0 text-xs font-medium text-gray-400 transition-colors group-hover:text-gray-700">Check again</span>
        ) : (
          !busy && <ArrowRight className="relative size-4 shrink-0 text-white/80 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2.5} />
        )}
      </button>
      {error && (
        <p role="status" className="mt-1.5 px-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
