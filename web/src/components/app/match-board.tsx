'use client'

import Link from 'next/link'
import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from 'react'
import { setMatchState } from '@/app/app/actions'
import { LEAVE_MS, MatchCard, prefersReducedMotion, type MatchCardData } from '@/components/app/match-card'
import { MatchDetail } from '@/components/app/match-detail'
import { useArrivals } from '@/components/app/use-arrivals'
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

const SPLIT_MQ = '(min-width: 1024px)'

const TABS = [
  { id: 'new', label: 'For you' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'dismissed', label: 'Dismissed' },
] as const
export type MatchTab = (typeof TABS)[number]['id']

type MenuId = 'sort' | 'filter'

function filterCount(q: MatchQuery) {
  return Number(q.unseen) + Number(q.fit != null) + q.places.length + Number(q.posted != null) + Number(q.salary)
}

function Menu({
  id,
  open,
  onOpenChange,
  label,
  active,
  badge,
  children,
}: {
  id: MenuId
  open: MenuId | null
  onOpenChange: (id: MenuId | null) => void
  label: string
  active?: boolean
  badge?: number
  children: React.ReactNode
}) {
  const shown = open === id
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!shown) return
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) onOpenChange(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(null)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [shown, onOpenChange])

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-expanded={shown}
        aria-haspopup="menu"
        onClick={() => onOpenChange(shown ? null : id)}
        className={cn(
          'press inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-sm transition-colors',
          active || shown ? 'bg-gray-900 font-medium text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:text-gray-900',
        )}
      >
        {label}
        {badge ? (
          <span className={cn('inline-flex min-w-5 justify-center rounded-full px-1 text-[11px] font-semibold leading-5', shown || active ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-700')}>
            {badge}
          </span>
        ) : null}
        <ChevronDown className={cn('size-3.5 opacity-70 transition-transform duration-200', shown && 'rotate-180')} />
      </button>
      {shown && (
        <div role="menu" className="absolute left-0 top-full z-30 mt-1.5 max-h-[min(24rem,calc(100vh-8rem))] min-w-48 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-lg">
          {children}
        </div>
      )}
    </div>
  )
}

function Item({
  on,
  children,
  onClick,
}: {
  on?: boolean
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={!!on}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors',
        on ? 'font-medium text-gray-900' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900',
      )}
    >
      <Check className={cn('size-3.5 shrink-0', on ? 'text-primary' : 'opacity-0')} strokeWidth={3} />
      {children}
    </button>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-0.5">
      <p className="px-3 pb-0.5 pt-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-400">{label}</p>
      {children}
    </div>
  )
}

export function MatchBoard({
  heading,
  tab,
  initialQuery,
  initialSelectedId,
  matches,
  lockedCount,
  counts,
  unseenCount,
  stillMatching,
  loadNew,
  empty,
}: {
  heading: React.ReactNode
  tab: MatchTab
  initialQuery: MatchQuery
  initialSelectedId: string | null
  matches: MatchCardData[]
  lockedCount: number
  counts: { saved: number; applied: number }
  unseenCount: number
  stillMatching: React.ReactNode
  /** The "Load new jobs" row, shown first in the list (the "For you" tab only). */
  loadNew?: React.ReactNode
  empty: React.ReactNode
}) {
  const [query, setQuery] = useState(initialQuery)
  const [open, setOpen] = useState<MenuId | null>(null)
  // null means "whichever card is on top", so when a "Load new jobs" run puts a better match first, the outline and the
  // detail pane move to it. A card the person picked further down stays put. (The address bar always names the open job,
  // so one that is also the top card on load counts as "on top".)
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const top = applyMatchQuery(matches, initialQuery)[0]?.id ?? null
    return initialSelectedId && initialSelectedId !== top ? initialSelectedId : null
  })
  const [reading, setReading] = useState(!!initialSelectedId)
  const [pendingId, setPendingId] = useState<string | null>(null)
  const pane = useRef<HTMLDivElement>(null)
  const [pending, start] = useTransition()

  const baseStates = useMemo(() => Object.fromEntries(matches.map((m) => [m.id, m.state])), [matches])
  const [states, setState] = useOptimistic(baseStates, (curr, update: { id: string; state: MatchCardData['state'] }) => ({
    ...curr,
    [update.id]: update.state,
  }))

  useEffect(() => {
    const ids = matches.filter((m) => m.isNew).map((m) => m.id)
    if (!ids.length) return
    const prev = document.cookie.match(new RegExp(`(?:^|; )${NEW_MATCHES_COOKIE}=([^;]*)`))?.[1]
    const merged = [...new Set([...(prev ? decodeURIComponent(prev).split(',') : []), ...ids].filter(Boolean))]
    document.cookie = `${NEW_MATCHES_COOKIE}=${merged.join(',')}; path=/; max-age=28800; SameSite=Lax`
  }, [matches])

  const { arrivals, list: listRef, onMove: calm } = useArrivals(useMemo(() => matches.map((m) => m.id), [matches]), tab)
  const visible = useMemo(() => applyMatchQuery(matches, query), [matches, query])
  const present = visible.filter((m) => (states[m.id] ?? m.state) === m.state)
  const firstPresentId = present[0]?.id ?? null
  const resolvedId = selectedId && present.some((m) => m.id === selectedId) ? selectedId : firstPresentId
  const selected = present.find((m) => m.id === resolvedId) ?? null
  const filtered = queryHasFilters(query)
  const showFilters = matches.length > 0 || filtered
  const activeFilters = filterCount(query)

  useEffect(() => {
    const job = window.matchMedia(SPLIT_MQ).matches || reading ? resolvedId : null
    window.history.replaceState(null, '', matchesHref(tab, query, job))
  }, [query, resolvedId, reading, tab])

  useEffect(() => {
    pane.current?.scrollTo({ top: 0 })
    if (reading && !window.matchMedia(SPLIT_MQ).matches) window.scrollTo({ top: 0 })
  }, [resolvedId, reading])

  const update = (next: MatchQuery) => setQuery(next)

  const select = (id: string) => {
    // On a phone the open listing replaces the list, so it must not change under someone who is reading it.
    setSelectedId(id === firstPresentId && window.matchMedia(SPLIT_MQ).matches ? null : id)
    setReading(true)
  }

  const move = (id: string, next: MatchCardData['state']) =>
    start(async () => {
      setPendingId(id)
      setState({ id, state: next })
      await Promise.all([setMatchState(id, next), prefersReducedMotion() ? null : new Promise((r) => setTimeout(r, LEAVE_MS))])
      setPendingId(null)
    })

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return
    e.preventDefault()
    const i = present.findIndex((m) => m.id === resolvedId)
    const next = e.key === 'ArrowDown' || e.key === 'j' ? present[Math.min(present.length - 1, Math.max(0, i) + 1)] : present[Math.max(0, (i < 0 ? 1 : i) - 1)]
    if (!next) return
    select(next.id)
    document.getElementById(`match-${next.id}`)?.scrollIntoView({ block: 'nearest' })
  }

  const split = !stillMatching && matches.length > 0 && visible.length > 0

  return (
    <div className={cn(split && 'lg:-mb-8 lg:flex lg:h-[calc(100dvh-5.5rem)] lg:flex-col lg:overflow-hidden')}>
      <div className={cn('fade-up mb-6 flex flex-wrap items-end justify-between gap-4 lg:mb-4 lg:shrink-0', reading && 'hidden lg:flex')}>
        {heading}
        <div className="flex max-w-full flex-wrap items-center gap-2">
          {showFilters && !stillMatching && (
            <>
              <Menu id="sort" open={open} onOpenChange={setOpen} label="Sort" active={query.sort !== 'match'}>
                {SORTS.map((s) => (
                  <Item
                    key={s.id}
                    on={query.sort === s.id}
                    onClick={() => {
                      update(setSort(query, s.id))
                      setOpen(null)
                    }}
                  >
                    {s.label}
                  </Item>
                ))}
              </Menu>
              <Menu id="filter" open={open} onOpenChange={setOpen} label="Filter" active={filtered} badge={activeFilters || undefined}>
                {unseenCount > 0 && (
                  <Item on={query.unseen} onClick={() => update(toggleUnseen(query))}>
                    New
                  </Item>
                )}
                <Group label="Fit">
                  {FITS.map((f) => (
                    <Item key={f.id} on={query.fit === f.id} onClick={() => update(toggleFit(query, f.id))}>
                      {f.label}
                    </Item>
                  ))}
                </Group>
                <Group label="Workplace">
                  {PLACES.map((p) => (
                    <Item key={p.id} on={query.places.includes(p.id)} onClick={() => update(togglePlace(query, p.id))}>
                      {p.label}
                    </Item>
                  ))}
                </Group>
                <Group label="Posted">
                  {POSTED.map((p) => (
                    <Item key={p.id} on={query.posted === p.id} onClick={() => update(togglePosted(query, p.id))}>
                      {p.label}
                    </Item>
                  ))}
                </Group>
                <div className="my-1 border-t border-gray-100" />
                <Item on={query.salary} onClick={() => update(toggleSalary(query))}>
                  Listed salary
                </Item>
                {filtered && (
                  <button
                    type="button"
                    onClick={() => {
                      update(clearFilters(query))
                      setOpen(null)
                    }}
                    className="w-full px-3 py-1.5 text-left text-sm text-gray-500 hover:bg-gray-50 hover:text-gray-800"
                  >
                    Clear filters
                  </button>
                )}
              </Menu>
            </>
          )}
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
      </div>

      {stillMatching}

      {stillMatching ? null : matches.length === 0 ? (
        empty
      ) : visible.length ? (
        <div className="lg:grid lg:h-full lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(17.5rem,22rem)_minmax(0,1fr)] lg:gap-4 lg:overflow-hidden">
          <div className={cn('min-h-0 lg:h-full lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:overscroll-x-none lg:touch-pan-y lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden', reading && 'hidden lg:block')}>
            {loadNew && <div className="mb-2">{loadNew}</div>}
            <div ref={listRef} onPointerMove={calm} role="listbox" aria-label="Matches" aria-activedescendant={selected ? `match-${selected.id}` : undefined} tabIndex={0} onKeyDown={onListKey} className="group/list space-y-2 outline-none">
              {visible.map((m, i) => (
                <MatchCard key={m.id} match={m} index={i} selected={m.id === resolvedId} state={states[m.id] ?? m.state} arrival={arrivals.get(m.id)} onSelect={() => select(m.id)} />
              ))}
            </div>
            {lockedCount > 0 && (
              <div style={{ '--i': Math.min(visible.length, 9) + 1 } as React.CSSProperties} className="fade-up mt-2 rounded-2xl border border-orange-200 bg-orange-50 p-6 text-center">
                <p className="font-hunt text-lg font-bold text-gray-900">
                  +{lockedCount} more {lockedCount === 1 ? 'match' : 'matches'} for you
                </p>
                <p className="mt-1 text-sm text-gray-600">Upgrade to see every match, with full explanations, every week.</p>
                <Link href="/app/settings" className="mt-4 inline-block rounded-full bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-orange-600">
                  See plans
                </Link>
              </div>
            )}
            <p className="mt-3 px-1 pb-2 text-center text-xs text-gray-500">
              Missing a company you&apos;d love to work for?{' '}
              <Link href="/app/settings#add-employer" className="font-medium text-primary hover:underline">
                Add it
              </Link>
            </p>
          </div>
          <div ref={pane} className={cn('min-h-0 lg:h-full lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden', !reading && 'hidden lg:block')}>
            {selected ? (
              <MatchDetail
                match={selected}
                state={states[selected.id] ?? selected.state}
                pending={pending && pendingId === selected.id}
                onMove={(next) => move(selected.id, next)}
                onBack={() => setReading(false)}
              />
            ) : (
              <div className="hidden rounded-2xl border border-gray-200 bg-white px-6 py-16 text-center lg:block">
                <p className="text-sm text-gray-500">Select a role to read the listing.</p>
              </div>
            )}
          </div>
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
