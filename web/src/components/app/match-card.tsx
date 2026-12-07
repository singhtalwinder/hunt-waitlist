'use client'

import { ArrowUpRight, Bookmark, Check, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { capture } from '@/components/app/track-once'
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
    employmentType: string | null
    salary: string | null
    postedAgo: string | null
    applyUrl: string
    closed: boolean
    description: string | null
    skills: string[]
  }
}

export const LIKELIHOOD: Record<string, string> = { high: 'Good chance of an interview', medium: 'Fair chance of an interview', low: 'Long shot' }

const WORKPLACE_LABEL: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' }
const EMPLOYMENT_LABEL: Record<string, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  internship: 'Internship',
  temporary: 'Temporary',
}

/** How long a card takes to fold away. The action is held at least this long so the server refresh never cuts it short. */
export const LEAVE_MS = 480
export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

function pretty(value: string | null | undefined, labels?: Record<string, string>): string | null {
  if (!value || value === 'unknown') return null
  return labels?.[value] ?? value.replace(/_/g, ' ')
}

export function jobMeta(job: MatchCardData['job']): string[] {
  return [
    job.location,
    pretty(job.workplace, WORKPLACE_LABEL),
    pretty(job.employmentType, EMPLOYMENT_LABEL),
    pretty(job.seniority),
    job.salary,
    job.postedAgo,
  ].filter((x): x is string => !!x)
}

export function MatchCard({
  match,
  index = 0,
  selected,
  state,
  onSelect,
  arrival,
}: {
  match: MatchCardData
  index?: number
  selected: boolean
  state: MatchCardData['state']
  onSelect: () => void
  /** Set when this card landed after the list was already on screen: its place in the batch, so they ease in one by one. */
  arrival?: number
}) {
  const leaving = state !== match.state
  const { job } = match
  const strong = match.verdict === 'strong'

  // A card that arrives into a visible list opens up from nothing (making room for itself, so the ones below slide down
  // instead of jumping), rises and fades in, a beat after the one before it. Decided once, when the card first mounts.
  const [order] = useState(arrival)
  const [entered, setEntered] = useState(order === undefined || prefersReducedMotion())
  const [settling, setSettling] = useState(!entered)
  useEffect(() => {
    if (entered) return
    // Two frames, so the closed state is painted before the open one and the transition has something to run from.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setEntered(true))
    })
    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [entered])
  const arriving = order !== undefined && settling

  return (
    <div
      style={
        {
          '--i': Math.min(index, 8),
          transitionDelay: arriving && entered ? `${(order ?? 0) * 70}ms` : undefined,
        } as React.CSSProperties
      }
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === 'grid-template-rows') setSettling(false)
      }}
      className={cn(
        'grid transition-[grid-template-rows,opacity,margin-bottom,transform]',
        order === undefined && 'fade-up',
        arriving ? 'duration-[450ms] ease-[var(--ease-out-expo)]' : 'duration-500 ease-[var(--ease-in-out-soft)]',
        leaving || !entered ? 'mb-0 grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr]',
        !entered && '-translate-y-3 scale-[0.98]',
      )}
    >
      <div className={cn('min-h-0', (leaving || arriving) && 'overflow-hidden')}>
        <article
          id={`match-${match.id}`}
          role="option"
          aria-selected={selected}
          tabIndex={selected ? 0 : -1}
          onClick={onSelect}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect()
            }
          }}
          className={cn(
            'cursor-pointer overflow-hidden rounded-xl border bg-white p-3.5 outline-none transition-[border-color,box-shadow,background-color] sm:p-4',
            selected ? 'border-gray-900 shadow-sm' : 'border-gray-200 hover:border-gray-300 group-data-[quiet]/list:hover:border-gray-200',
          )}
        >
          <div className="flex items-start gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-50 font-hunt text-sm font-bold text-gray-500">
              {job.logoUrl ? <img src={job.logoUrl} alt="" className="size-full object-contain" /> : job.company.slice(0, 1)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                {match.isNew && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-white">New</span>}
                <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', strong ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700')}>
                  {strong ? 'Strong fit' : 'Stretch'} · {match.score}
                </span>
                {job.closed && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">No longer listed</span>}
              </div>
              <h3 className="mt-1.5 text-[15px] font-semibold leading-5 text-gray-900 break-words">{job.title}</h3>
              <p className="text-sm text-gray-600 break-words">{job.company}</p>
            </div>
          </div>
        </article>
      </div>
    </div>
  )
}

export function MatchActions({
  match,
  state,
  onMove,
}: {
  match: MatchCardData
  state: MatchCardData['state']
  onMove: (next: MatchCardData['state']) => void
}) {
  const { job } = match
  return (
    <div className="flex flex-wrap items-center gap-2">
      {state !== 'dismissed' && state !== 'applied' && (
        <button type="button" onClick={() => onMove('dismissed')} className="press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100">
          <X className="size-4" /> Not for me
        </button>
      )}
      {state === 'dismissed' && (
        <button type="button" onClick={() => onMove('new')} className="press rounded-full px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100">
          Undo
        </button>
      )}
      {state !== 'applied' && (
        <button
          type="button"
          onClick={() => onMove(state === 'saved' ? 'new' : 'saved')}
          className={cn('press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm hover:bg-gray-100', state === 'saved' ? 'text-primary' : 'text-gray-600')}
        >
          <Bookmark className={cn('size-4 transition-[fill] duration-300', state === 'saved' && 'fill-current')} /> {state === 'saved' ? 'Saved' : 'Save'}
        </button>
      )}
      <button
        type="button"
        onClick={() => onMove(state === 'applied' ? 'saved' : 'applied')}
        className={cn('press inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm hover:bg-gray-100', state === 'applied' ? 'text-green-700' : 'text-gray-600')}
      >
        <Check className="size-4" /> {state === 'applied' ? 'Applied' : 'I applied'}
      </button>
      {!job.closed && (
        <a
          href={job.applyUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => capture('apply_cta_clicked', { matchId: match.id, company: job.company, source: 'cta' })}
          className="press inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-gray-700"
        >
          View &amp; apply <ArrowUpRight className="size-4" />
        </a>
      )}
    </div>
  )
}
