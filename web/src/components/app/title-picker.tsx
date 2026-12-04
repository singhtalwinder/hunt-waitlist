'use client'

import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { suggestTitles } from '@/app/app/actions'
import { isNotATitle } from '@/lib/engine/title-profile'

const DISPLAY = 12

function filterTitles(titles: string[], query: string, limit: number): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return titles.slice(0, limit)
  return titles
    .filter((t) => t.toLowerCase().includes(q))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)) || a.localeCompare(b))
    .slice(0, limit)
}

let corpus: string[] = []
let corpusLoad: Promise<string[]> | null = null

function loadCorpus(): Promise<string[]> {
  if (corpus.length) return Promise.resolve(corpus)
  if (corpusLoad) return corpusLoad
  corpusLoad = suggestTitles('')
    .then((titles) => {
      if (titles.length) corpus = titles
      return titles
    })
    .finally(() => {
      corpusLoad = null
    })
  return corpusLoad
}

/** Start loading collected titles before the picker is on screen, so the list is ready when they reach it. */
export function prefetchTitles() {
  void loadCorpus()
}

/**
 * Pick several job titles from the ones we have collected, searching as you type. Anything not in the list can
 * still be added as typed, since the point is what they want, not only what is open today.
 */
export function TitlePicker({
  value,
  onChange,
  placeholder = 'Search job titles…',
  autoFocus,
  size = 'default',
  minChars = 0,
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  autoFocus?: boolean
  size?: 'default' | 'lg'
  /** Don't search or show a list until this many characters are typed. 0 shows common titles on focus. */
  minChars?: number
}) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<string[]>(() => (minChars === 0 ? corpus.slice(0, DISPLAY) : []))
  const [loading, setLoading] = useState(!corpus.length)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(0)

  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase())
  const typed = query.trim()
  const ready = typed.length >= minChars
  const canAddTyped = ready && !!typed && !isNotATitle(typed) && !options.some((o) => o.toLowerCase() === typed.toLowerCase())
  const rows = ready
    ? [...options.map((title) => ({ title, custom: false })), ...(canAddTyped ? [{ title: typed, custom: true }] : [])]
    : []
  const showList = ready && (size === 'lg' || open)

  useEffect(() => {
    let cancelled = false
    void loadCorpus().then((titles) => {
      if (cancelled || query.trim()) return
      if (titles.length) setOptions(filterTitles(titles, '', DISPLAY))
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
    // Load once so the list is ready on first focus; typing is handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep a local copy of collected titles and filter it as they type, so the list never waits on the network.
  useEffect(() => {
    if (!showList) {
      latest.current++
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false)
      return
    }
    const apply = (titles: string[]) => {
      setOptions(filterTitles(titles, query, DISPLAY))
      setActive(0)
    }
    if (corpus.length) {
      apply(corpus)
      setLoading(false)
    }

    const local = corpus.length ? filterTitles(corpus, query, DISPLAY) : []
    const needServer = !corpus.length || (!!typed && local.length < 5)
    if (!needServer) return

    const id = ++latest.current
    const timer = setTimeout(
      async () => {
        setLoading(true)
        const found = typed ? await suggestTitles(query).catch(() => [] as string[]) : await loadCorpus().catch(() => [] as string[])
        if (id !== latest.current) return
        apply(found.length ? found : corpus)
        setLoading(false)
      },
      corpus.length ? 120 : 0,
    )
    return () => clearTimeout(timer)
  }, [query, showList])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  useEffect(() => {
    if (!autoFocus) return
    input.current?.focus()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (minChars === 0) setOpen(true)
  }, [autoFocus, minChars])

  const toggle = (title: string) => {
    onChange(has(title) ? value.filter((v) => v.toLowerCase() !== title.toLowerCase()) : [...value, title.slice(0, 120)])
    setQuery('')
    input.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, Math.max(rows.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      // Never submit the profile form from here.
      e.preventDefault()
      const row = showList ? rows[active] : undefined
      if (row) toggle(row.title)
      else if (typed && !isNotATitle(typed)) toggle(typed)
    } else if (e.key === 'Escape') {
      setOpen(false)
    } else if (e.key === 'Backspace' && !query && value.length) {
      onChange(value.slice(0, -1))
    }
  }

  return (
    <div ref={box} className="relative">
      <div
        onClick={() => {
          input.current?.focus()
          setOpen(true)
        }}
        className={
          size === 'lg'
            ? 'flex min-h-12 w-full cursor-text flex-wrap items-center gap-1.5 rounded-xl border-2 border-gray-200 bg-white px-3 py-2 transition-colors duration-200 focus-within:border-primary'
            : 'flex min-h-9 w-full cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50'
        }
      >
        {value.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 rounded-full bg-orange-50 py-0.5 pl-2.5 pr-1 text-sm text-gray-800 ring-1 ring-orange-200">
            {t}
            <button
              type="button"
              aria-label={`Remove ${t}`}
              onClick={(e) => {
                e.stopPropagation()
                onChange(value.filter((v) => v !== t))
              }}
              className="rounded-full p-0.5 text-gray-400 transition-colors hover:bg-orange-100 hover:text-gray-700"
            >
              <X className="size-3.5" />
            </button>
          </span>
        ))}
        <input
          ref={input}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          maxLength={120}
          placeholder={value.length ? 'Add another…' : placeholder}
          onChange={(e) => {
            setQuery(e.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          autoFocus={autoFocus}
          className={
            size === 'lg'
              ? 'min-w-32 flex-1 bg-transparent px-1 py-0.5 text-base outline-none placeholder:text-sm placeholder:text-muted-foreground'
              : 'min-w-32 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground'
          }
        />
        {size !== 'lg' && <ChevronDown className={`mr-1 size-4 shrink-0 text-gray-400 transition-transform duration-200 ${showList ? 'rotate-180' : ''}`} />}
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          className={
            size === 'lg'
              ? 'relative mt-3 max-h-72 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1'
              : 'absolute z-50 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg'
          }
        >
          {!query && options.length > 0 && <li className="px-3 pb-1 pt-2 text-xs uppercase tracking-wide text-gray-400">Common titles right now</li>}
          {rows.map((r, i) => {
            const on = has(r.title)
            return (
              <li
                key={`${r.custom}-${r.title}`}
                role="option"
                aria-selected={on}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggle(r.title)}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-gray-100' : ''}`}
              >
                <span className="flex min-w-0 items-center gap-2 text-gray-800">
                  {r.custom && <Plus className="size-3.5 shrink-0 text-primary" />}
                  <span className="truncate">{r.custom ? `Add “${r.title}”` : r.title}</span>
                </span>
                {on && <Check className="size-4 shrink-0 text-primary" />}
              </li>
            )
          })}
          {!rows.length && <li className="px-3 py-2 text-sm text-gray-500">{loading ? 'Searching…' : 'Type a title to add it.'}</li>}
          {loading && rows.length > 0 && <li className="px-3 py-1.5 text-xs text-gray-400">Searching…</li>}
        </ul>
      )}
    </div>
  )
}
