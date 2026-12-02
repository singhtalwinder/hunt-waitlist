'use client'

import { Check, ChevronLeft, CircleAlert } from 'lucide-react'
import { jobMeta, LIKELIHOOD, MatchActions, type MatchCardData } from '@/components/app/match-card'
import { capture } from '@/components/app/track-once'
import { cn } from '@/lib/utils'

export function MatchDetail({
  match,
  state,
  pending,
  onMove,
  onBack,
}: {
  match: MatchCardData
  state: MatchCardData['state']
  pending: boolean
  onMove: (next: MatchCardData['state']) => void
  onBack: () => void
}) {
  const { job } = match
  const strong = match.verdict === 'strong'
  const meta = jobMeta(job)

  return (
    <article className={cn('rounded-2xl border border-gray-200 bg-white', pending && 'opacity-60')}>
      <div className="border-b border-gray-100 px-4 py-4 sm:px-6">
        <button
          type="button"
          onClick={onBack}
          className="press mb-3 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-900 lg:hidden"
        >
          <ChevronLeft className="size-4" /> All matches
        </button>
        <div className="flex items-start gap-3 sm:gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-50 font-hunt text-lg font-bold text-gray-500">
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
            <h2 className="mt-2 text-xl font-semibold leading-snug break-words text-gray-900">{job.title}</h2>
            <p className="text-sm text-gray-600 break-words">{job.company}</p>
            {meta.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {meta.map((x) => (
                  <li key={x} className="rounded-full bg-gray-50 px-2.5 py-0.5 text-xs text-gray-600 ring-1 ring-gray-200">
                    {x}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {match.interviewLikelihood && <span className="mr-auto text-xs text-gray-500">{LIKELIHOOD[match.interviewLikelihood]}</span>}
          <MatchActions match={match} state={state} onMove={onMove} />
        </div>
      </div>

      <div className="space-y-6 px-4 py-5 sm:px-6">
        {match.why && <p className="leading-relaxed text-gray-700">{match.why}</p>}

        {(match.strengths.length > 0 || match.stretches.length > 0) && (
          <div className="grid gap-4 sm:grid-cols-2">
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

        {job.skills.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {job.skills.slice(0, 16).map((s) => (
              <span key={s} className="rounded-full bg-gray-50 px-2.5 py-0.5 text-xs text-gray-600 ring-1 ring-gray-200">
                {s}
              </span>
            ))}
          </div>
        )}

        <section>
          <h3 className="text-[11px] font-medium uppercase tracking-wide text-gray-400">Job description</h3>
          {job.description ? (
            <div className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed text-gray-700">{job.description}</div>
          ) : (
            <p className="mt-3 text-sm text-gray-500">
              We don&apos;t have the listing text for this one.
              {!job.closed && (
                <>
                  {' '}
                  <a
                    href={job.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => capture('apply_cta_clicked', { matchId: match.id, company: job.company, source: 'listing' })}
                    className="font-medium text-gray-800 underline decoration-gray-300 underline-offset-2 hover:decoration-gray-800"
                  >
                    Read it on the company site
                  </a>
                  .
                </>
              )}
            </p>
          )}
        </section>
      </div>
    </article>
  )
}
