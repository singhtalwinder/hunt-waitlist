'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { MatchCard, type MatchCardData } from '@/components/app/match-card'
import {
  applyMatchQuery,
  clearFilters,
  FITS,
  matchesHref,
  NEW_MATCHES_COOKIE,
  PLACES,
  POSTED,
  queryHasFilters,
  setSort,
  SORTS,
  toggleFit,
  togglePlace,
  togglePosted,
  toggleSalary,
  toggleUnseen,
  type MatchQuery,
} from '@/lib/match/list'
import { cn } from '@/lib/utils'

const TABS = [
  { id: 'new', label: 'For you' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'dismissed', label: 'Dismissed' },
] as const
export type MatchTab = (typeof TABS)[number]['id']

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'press inline-flex items-center rounded-full px-3 py-1 text-sm transition-colors',
        on ? 'bg-gray-900 font-medium text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:text-gray-900',
      )}
    >
      {children}
    </button>
  )
}

export function MatchBoard({
  heading,
  tab,
  initialQuery,
  matches,
  lockedCount,
  counts,
  unseenCount,
  stillMatching,
  empty,
}: {
  heading: React.ReactNode
  tab: MatchTab
  initialQuery: MatchQuery
  matches: MatchCardData[]
  lockedCount: number
  counts: { saved: number; applied: number }
  unseenCount: number
  stillMatching: React.ReactNode
  empty: React.ReactNode
}) {
  const [query, setQuery] = useState(initialQuery)

  useEffect(() => {
    const ids = matches.filter((m) => m.isNew).map((m) => m.id)
    if (!ids.length) return
    const prev = document.cookie.match(new RegExp(`(?:^|; )${NEW_MATCHES_COOKIE}=([^;]*)`))?.[1]
    const merged = [...new Set([...(prev ? decodeURIComponent(prev).split(',') : []), ...ids].filter(Boolean))]
    document.cookie = `${NEW_MATCHES_COOKIE}=${merged.join(',')}; path=/; max-age=28800; SameSite=Lax`
  }, [matches])

  const visible = useMemo(() => applyMatchQuery(matches, query), [matches, query])
  const filtered = queryHasFilters(query)
  const showFilters = matches.length > 0 || filtered

  const update = (next: MatchQuery) => {
    setQuery(next)
    window.history.replaceState(null, '', matchesHref(tab, next))
  }

  return (
    <div>
      <div className="fade-up mb-6 flex flex-wrap items-end justify-between gap-4">
        {heading}
        <nav className="flex max-w-full gap-1 overflow-x-auto rounded-full bg-gray-100 p-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map((t) => (
            <Link
              key={t.id}
              href={matchesHref(t.id, query)}
              className={cn('whitespace-nowrap rounded-full px-3 py-1.5 transition-colors sm:px-3.5', tab === t.id ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900')}
            >
              {t.label}
              {t.id === 'new' && unseenCount > 0 && (
                <span className="ml-1.5 inline-flex min-w-5 justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 text-white">{unseenCount}</span>
              )}
              {(t.id === 'saved' || t.id === 'applied') && counts[t.id] > 0 && <span className="ml-1 text-gray-400">{counts[t.id]}</span>}
            </Link>
          ))}
        </nav>
      </div>

      {stillMatching}

      {showFilters && !stillMatching && (
        <div className="fade-up mb-5 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-400">Sort</span>
            {SORTS.map((s) => (
              <Chip key={s.id} on={query.sort === s.id} onClick={() => update(setSort(query, s.id))}>
                {s.label}
              </Chip>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-gray-400">Filter</span>
            {unseenCount > 0 && (
              <Chip on={query.unseen} onClick={() => update(toggleUnseen(query))}>
                New
              </Chip>
            )}
            {FITS.map((f) => (
              <Chip key={f.id} on={query.fit === f.id} onClick={() => update(toggleFit(query, f.id))}>
                {f.label}
              </Chip>
            ))}
            {PLACES.map((p) => (
              <Chip key={p.id} on={query.places.includes(p.id)} onClick={() => update(togglePlace(query, p.id))}>
                {p.label}
              </Chip>
            ))}
            {POSTED.map((p) => (
              <Chip key={p.id} on={query.posted === p.id} onClick={() => update(togglePosted(query, p.id))}>
                {p.label}
              </Chip>
            ))}
            <Chip on={query.salary} onClick={() => update(toggleSalary(query))}>
              Listed salary
            </Chip>
            {filtered && (
              <button type="button" onClick={() => update(clearFilters(query))} className="px-1 text-sm text-gray-500 underline-offset-2 hover:text-gray-800 hover:underline">
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {stillMatching ? null : matches.length === 0 ? (
        empty
      ) : visible.length ? (
        <div className="space-y-4">
          {visible.map((m, i) => (
            <MatchCard key={m.id} match={m} index={i} />
          ))}
          {lockedCount > 0 && (
            <div style={{ '--i': Math.min(visible.length, 9) + 1 } as React.CSSProperties} className="fade-up rounded-2xl border border-orange-200 bg-orange-50 p-6 text-center">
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
        <div className="fade-up rounded-2xl border border-gray-200 bg-white px-6 py-8 text-center">
          <h2 className="font-hunt text-xl font-bold">Nothing matches these filters</h2>
          <p className="mt-1.5 text-sm text-gray-600">Try clearing one, or reset them all.</p>
          <button
            type="button"
            onClick={() => update(clearFilters(query))}
            className="mt-5 inline-flex h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-white hover:bg-orange-600"
          >
            Clear filters
          </button>
        </div>
      )}
    </div>
  )
}
