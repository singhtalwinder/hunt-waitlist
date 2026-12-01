'use client'

import { ArrowUpRight, Bookmark, Check, CircleAlert, X } from 'lucide-react'
import { useOptimistic, useTransition } from 'react'
import { setMatchState } from '@/app/app/actions'
import { cn } from '@/lib/utils'

export interface MatchCardData {
  id: string
  score: number
  verdict: string
  state: 'new' | 'saved' | 'dismissed' | 'applied'
  why: string
  strengths: string[]
  stretches: string[]
  interviewLikelihood: string | null
  isNew: boolean
  workplace: string | null
  postedMs: number | null
  salaryValue: number | null
  job: {
    title: string
    company: string
    logoUrl: string | null
    location: string | null
    workplace: string | null
    seniority: string | null
    salary: string | null
    postedAgo: string | null
    applyUrl: string
    closed: boolean
  }
}

const LIKELIHOOD: Record<string, string> = { high: 'Good chance of an interview', medium: 'Fair chance of an interview', low: 'Long shot' }

/** How long a card takes to fold away. The action is held at least this long so the server refresh never cuts it short. */
const LEAVE_MS = 480
const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function MatchCard({ match, index = 0 }: { match: MatchCardData; index?: number }) {
  const [state, setOptimistic] = useOptimistic(match.state)
  const [pending, start] = useTransition()
  const move = (next: MatchCardData['state']) =>
    start(async () => {
      setOptimistic(next)
      await Promise.all([setMatchState(match.id, next), prefersReducedMotion() ? null : new Promise((r) => setTimeout(r, LEAVE_MS))])
    })

  // Every tab is one state, so any change moves the card to another tab: fold it away instead of letting it vanish.
  const leaving = state !== match.state

  const { job } = match
  const strong = match.verdict === 'strong'
  return (
    <div
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
      className={cn(
        'fade-up grid transition-[grid-template-rows,opacity,margin-bottom] duration-500 ease-[var(--ease-in-out-soft)]',
        leaving ? 'mb-0 grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]',
      )}
    >
    <div className={cn('min-h-0', leaving && 'overflow-hidden')}>
    <article className={cn('lift rounded-2xl border bg-white p-4 sm:p-6', pending && !leaving && 'opacity-60', strong ? 'border-gray-200' : 'border-gray-200/70')}>
      <div className="flex items-start gap-3 sm:gap-4">
        <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-50 font-hunt text-lg font-bold text-gray-500">
          {job.logoUrl ? <img src={job.logoUrl} alt="" className="size-full object-contain" /> : job.company.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {match.isNew && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold text-white">New</span>}
            <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-semibold', strong ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700')}>
              {strong ? 'Strong fit' : 'Stretch'} · {match.score}
            </span>
            {job.closed && <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-500">No longer listed</span>}
          </div>
          <h3 className="mt-2 text-lg font-semibold leading-snug text-gray-900">{job.title}</h3>
          <p className="text-sm text-gray-600">
            {job.company}
            {[job.location, job.workplace && job.workplace !== 'unknown' ? job.workplace : null, job.salary, job.postedAgo].filter(Boolean).map((x) => (
              <span key={x} className="text-gray-400"> · {x}</span>
            ))}
          </p>
        </div>
      </div>

      <p className="mt-4 leading-relaxed text-gray-700">{match.why}</p>

      {(match.strengths.length > 0 || match.stretches.length > 0) && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {match.strengths.length > 0 && (
            <ul className="space-y-1.5 text-sm text-gray-700">
              {match.strengths.map((s) => (
                <li key={s} className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-green-600" />
                  {s}
                </li>
              ))}
            </ul>
          )}
          {match.stretches.length > 0 && (
            <ul className="space-y-1.5 text-sm text-gray-600">
              {match.stretches.map((s) => (
                <li key={s} className="flex gap-2">
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  {s}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4">
        {match.interviewLikelihood && <span className="mr-auto text-xs text-gray-500">{LIKELIHOOD[match.interviewLikelihood]}</span>}
        {state !== 'dismissed' && state !== 'applied' && (
          <button onClick={() => move('dismissed')} className="press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100">
            <X className="size-4" /> Not for me
          </button>
        )}
        {state === 'dismissed' && (
          <button onClick={() => move('new')} className="press rounded-full px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100">
            Undo
          </button>
        )}
        {state !== 'applied' && (
          <button
            onClick={() => move(state === 'saved' ? 'new' : 'saved')}
            className={cn('press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm hover:bg-gray-100', state === 'saved' ? 'text-primary' : 'text-gray-600')}
          >
            <Bookmark className={cn('size-4 transition-[fill] duration-300', state === 'saved' && 'fill-current')} /> {state === 'saved' ? 'Saved' : 'Save'}
          </button>
        )}
        <button
          onClick={() => move(state === 'applied' ? 'saved' : 'applied')}
          className={cn('press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm hover:bg-gray-100', state === 'applied' ? 'text-green-700' : 'text-gray-600')}
        >
          <Check className="size-4" /> {state === 'applied' ? 'Applied' : 'I applied'}
        </button>
        {!job.closed && (
          <a
            href={job.applyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="press inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-gray-700"
          >
            View &amp; apply <ArrowUpRight className="size-4" />
          </a>
        )}
      </div>
    </article>
    </div>
    </div>
  )
}
