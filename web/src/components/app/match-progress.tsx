'use client'

import { useEffect, useState } from 'react'
import { barFraction, buildSteps, MATCH_STAGES, MIN_STEP_MS, stageIndex, type MatchProgress, type MatchStep } from '@/lib/match/progress'
import { RefreshPoller } from './refresh-poller'

/** Keep polling for as long as the server will still treat the first run as in progress (6 minutes at 2.5s). */
const POLL_EVERY_MS = 2500
const POLL_TIMES = 144

function StepIcon({ state }: { state: MatchStep['state'] }) {
  if (state === 'done') {
    return (
      <span className="pop-in flex size-5 items-center justify-center rounded-full bg-primary text-white" aria-hidden>
        <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      </span>
    )
  }
  if (state === 'active') {
    return <span className="block size-5 animate-spin rounded-full border-[3px] border-orange-200 border-t-primary" aria-hidden />
  }
  return (
    <span className="flex size-5 items-center justify-center" aria-hidden>
      <span className="size-2 rounded-full bg-gray-300" />
    </span>
  )
}

/**
 * Shown in place of the matches while a new account's first list is being made. It walks through what the matcher is
 * really doing. The step it shows follows the matcher's real stage, one step at a time, and never gets ahead of it.
 */
export function MatchProgressView({ progress, retrying = false, poll = true }: { progress: MatchProgress | null; retrying?: boolean; poll?: boolean }) {
  const target = stageIndex(progress)
  // The step on screen trails the real one just enough that quick steps are seen ticking over, one by one.
  const [shown, setShown] = useState(0)
  // Time spent on the shown step, counted in ticks so the server render and the first client render agree.
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (shown >= target) return
    const id = setTimeout(() => {
      setShown((s) => Math.min(s + 1, target))
      setElapsed(0)
    }, MIN_STEP_MS)
    return () => clearTimeout(id)
  }, [shown, target])

  useEffect(() => {
    const id = setInterval(() => setElapsed((e) => e + 250), 250)
    return () => clearInterval(id)
  }, [])

  const steps = buildSteps(shown)
  const percent = Math.round(barFraction(Math.min(shown, MATCH_STAGES.length - 1), elapsed) * 100)

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-9rem)] max-w-md flex-col justify-center py-6" role="status" aria-live="polite" aria-busy="true">
      {poll && <RefreshPoller everyMs={POLL_EVERY_MS} maxTimes={POLL_TIMES} />}
      <div className="fade-up text-center">
        <h1 className="font-hunt text-2xl font-bold text-black sm:text-3xl">{retrying ? 'Trying again…' : 'Finding your matches…'}</h1>
        <p className="mt-3 text-sm text-gray-600 sm:text-base">We check every open role against your profile and what you told us. This usually takes about a minute.</p>
      </div>

      <div className="mt-8 h-1.5 overflow-hidden rounded-full bg-orange-100" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${percent}%` }} />
      </div>

      <ol className="mt-10 space-y-6">
        {steps.map((step, i) => (
          <li
            key={step.id}
            style={{ '--i': i + 2 } as React.CSSProperties}
            className={`fade-up flex items-start gap-4 transition-opacity duration-500 ${step.state === 'pending' ? 'opacity-45' : ''}`}
            aria-current={step.state === 'active' ? 'step' : undefined}
          >
            <div className="pt-px">
              <StepIcon state={step.state} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-hunt text-base font-bold leading-5 text-gray-900">{step.title}</h2>
              {step.state === 'active' && <p className="fade-up mt-1.5 text-sm text-gray-600">{step.note}</p>}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
