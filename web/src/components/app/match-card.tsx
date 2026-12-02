'use client'

import { ArrowUpRight, Bookmark, Check, X } from 'lucide-react'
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
}: {
  match: MatchCardData
  index?: number
  selected: boolean
  state: MatchCardData['state']
  onSelect: () => void
}) {
  const leaving = state !== match.state
  const { job } = match
  const strong = match.verdict === 'strong'
  const place = pretty(job.workplace, WORKPLACE_LABEL) ?? job.location

  return (
    <div
      style={{ '--i': Math.min(index, 8) } as React.CSSProperties}
      className={cn(
        'fade-up grid min-h-12 transition-[grid-template-rows,opacity] duration-500 ease-[var(--ease-in-out-soft)] lg:min-h-8 lg:max-h-14',
        leaving ? 'grid-rows-[0fr] opacity-0 lg:flex-none lg:min-h-0 lg:max-h-0' : 'grid-rows-[1fr] lg:flex-1',
      )}
    >
      <div className="min-h-0 overflow-hidden">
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
            'relative flex h-12 cursor-pointer items-center gap-2.5 px-3 outline-none lg:h-full',
            selected ? 'bg-gray-50' : 'hover:bg-gray-50/80',
          )}
        >
          {selected && <span className="absolute inset-y-0 left-0 w-0.5 bg-gray-900" />}
          <div className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md bg-gray-50 font-hunt text-xs font-bold text-gray-500">
            {job.logoUrl ? <img src={job.logoUrl} alt="" className="size-full object-contain" /> : job.company.slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h3 className="truncate text-[13px] font-semibold leading-4 text-gray-900">{job.title}</h3>
              {match.isNew && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="New" />}
            </div>
            <p className="truncate text-[11px] leading-4 text-gray-500">
              {job.company}
              {place && <span className="text-gray-400"> · {place}</span>}
              {job.closed && <span className="text-gray-400"> · Closed</span>}
            </p>
          </div>
          <span className={cn('shrink-0 text-[11px] font-semibold tabular-nums', strong ? 'text-green-700' : 'text-amber-700')}>{match.score}</span>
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
