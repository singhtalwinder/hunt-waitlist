'use client'

import { buildSteps, progressFraction, type MatchCriteria, type MatchProgress, type MatchStep } from '@/lib/match/progress'
import { RefreshPoller } from './refresh-poller'

/** Keep polling for as long as the server will still treat the first run as in progress (6 minutes at 3s). */
const POLL_TIMES = 120

function StepIcon({ state }: { state: MatchStep['state'] }) {
  if (state === 'done') {
    return (
      <span className="pop-in flex size-6 items-center justify-center rounded-full bg-primary text-white" aria-hidden>
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      </span>
    )
  }
  if (state === 'active') {
    return <span className="size-6 animate-spin rounded-full border-[3px] border-orange-100 border-t-primary" aria-hidden />
  }
  return <span className="flex size-6 items-center justify-center" aria-hidden><span className="size-2 rounded-full bg-gray-300" /></span>
}

/**
 * Shown in place of the matches while a new account's first list is being made. It walks through what the matcher is
 * really doing for this person, with the numbers it has at each point and the answers of theirs that each step applied.
 */
export function MatchProgressView({ progress, criteria, retrying = false, poll = true }: { progress: MatchProgress | null; criteria: MatchCriteria; retrying?: boolean; poll?: boolean }) {
  const steps = buildSteps(progress, criteria)
  const percent = Math.round(progressFraction(progress) * 100)

  return (
    <div className="mx-auto max-w-xl py-4 sm:py-10" role="status" aria-live="polite" aria-busy="true">
      {poll && <RefreshPoller everyMs={3000} maxTimes={POLL_TIMES} />}
      <div className="fade-up text-center">
        <h1 className="font-hunt text-2xl font-bold text-black sm:text-3xl">{retrying ? 'Trying again…' : 'Finding your matches…'}</h1>
        <p className="mt-2 text-gray-600">We check every open role against your profile and what you told us. This usually takes about a minute.</p>
      </div>

      <div className="mt-6 h-1.5 overflow-hidden rounded-full bg-orange-100" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-[width] duration-1000 ease-[var(--ease-out-expo)]" style={{ width: `${percent}%` }} />
      </div>

      <ol className="mt-8 space-y-5">
        {steps.map((step, i) => (
          <li
            key={step.id}
            style={{ '--i': i + 2 } as React.CSSProperties}
            className={`fade-up flex gap-4 transition-opacity duration-500 ${step.state === 'pending' ? 'opacity-45' : ''}`}
            aria-current={step.state === 'active' ? 'step' : undefined}
          >
            <div className="pt-0.5">
              <StepIcon state={step.state} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-hunt text-base font-bold text-gray-900">{step.title}</h2>
              <p className="mt-0.5 text-sm text-gray-600">{step.note}</p>
              {step.chips && step.chips.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {step.chips.map((chip, c) => (
                    <li
                      key={chip}
                      style={{ '--i': c } as React.CSSProperties}
                      className="fade-up rounded-full border border-orange-100 bg-orange-50/60 px-2.5 py-1 text-xs font-medium text-gray-800"
                    >
                      {chip}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
