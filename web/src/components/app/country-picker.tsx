'use client'

import { Check, ChevronDown, Plus, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { COUNTRIES, countryLabel } from '@/lib/candidate/countries'

/**
 * Pick countries from the full list, searching as you type. `max={1}` is a single country (where they live).
 * `suggested` is offered as a one-tap chip while nothing is chosen (the country they live in is the usual first answer).
 */
export function CountryPicker({
  value,
  onChange,
  suggested,
  placeholder = 'Search countries…',
  max,
  size = 'default',
  autoFocus,
}: {
  value: string[]
  onChange: (next: string[]) => void
  suggested?: { id: string; hint: string } | null
  placeholder?: string
  max?: number
  size?: 'default' | 'lg'
  autoFocus?: boolean
}) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const single = max === 1

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = q ? COUNTRIES.filter((c) => c.label.toLowerCase().includes(q)) : COUNTRIES
    return [...list].sort((a, b) => Number(b.label.toLowerCase().startsWith(q)) - Number(a.label.toLowerCase().startsWith(q))).slice(0, 60)
  }, [query])

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  useEffect(() => {
    if (!autoFocus) return
    input.current?.focus()
  }, [autoFocus])

  const toggle = (id: string) => {
    const next = value.includes(id) ? value.filter((v) => v !== id) : single ? [id] : [...value, id]
    onChange(next)
    setQuery('')
    setActive(0)
    if (single) setOpen(false)
    else input.current?.focus()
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
      e.preventDefault()
      if (open && rows[active]) toggle(rows[active].id)
    } else if (e.key === 'Escape') {
      setOpen(false)
    } else if (e.key === 'Backspace' && !query && value.length) {
      onChange(value.slice(0, -1))
    }
  }

  const showSuggestion = !!suggested && !value.length && !!countryLabel(suggested.id)

  return (
    <div ref={box} className="relative">
      <div
        onClick={() => {
          input.current?.focus()
          setOpen(true)
        }}
        className={
          size === 'lg'
            ? 'relative flex min-h-12 w-full cursor-text flex-wrap items-center gap-1.5 rounded-xl border-2 border-gray-200 bg-white py-2 pl-3 pr-10 transition-colors duration-200 focus-within:border-primary'
            : 'relative flex min-h-9 w-full cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent py-1.5 pl-2 pr-8 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50'
        }
      >
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-orange-50 py-0.5 pl-2.5 pr-1 text-sm text-gray-800 ring-1 ring-orange-200">
            {countryLabel(id) ?? id}
            <button
              type="button"
              aria-label={`Remove ${countryLabel(id) ?? id}`}
              onClick={(e) => {
                e.stopPropagation()
                onChange(value.filter((v) => v !== id))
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
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          value={query}
          placeholder={value.length ? (single ? 'Change…' : 'Add another…') : placeholder}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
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
        <span className={`pointer-events-none absolute inset-y-0 flex items-center ${size === 'lg' ? 'right-3' : 'right-2.5'}`}>
          <ChevronDown className={`size-4 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
        </span>
      </div>

      {showSuggestion && suggested && (
        <button
          type="button"
          onClick={() => toggle(suggested.id)}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-dashed border-gray-300 px-3 py-1 text-sm text-gray-600 transition-colors hover:border-primary hover:text-gray-900"
        >
          <Plus className="size-3.5" /> {countryLabel(suggested.id)} <span className="text-gray-400">({suggested.hint})</span>
        </button>
      )}

      {open && (
        <ul id={listId} role="listbox" aria-multiselectable={!single} className="absolute z-30 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
          {rows.map((c, i) => {
            const on = value.includes(c.id)
            return (
              <li
                key={c.id}
                role="option"
                aria-selected={on}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggle(c.id)}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ${i === active ? 'bg-gray-100' : ''}`}
              >
                <span className="truncate text-gray-800">{c.label}</span>
                {on && <Check className="size-4 shrink-0 text-primary" />}
              </li>
            )
          })}
          {!rows.length && <li className="px-3 py-2 text-sm text-gray-500">No country matches that.</li>}
        </ul>
      )}
    </div>
  )
}
