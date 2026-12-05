'use client'

import { Check, ChevronDown, Plus } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { LANGUAGES, normalizeLanguages } from '@/lib/candidate/profile'
import { ChipGroup } from './chips'

/**
 * Spoken languages: search the list, or tap a suggestion. Programming languages are dropped on add.
 */
export function LanguagePicker({
  value,
  onChange,
  autoFocus,
  size = 'default',
}: {
  value: string[]
  onChange: (next: string[]) => void
  autoFocus?: boolean
  size?: 'default' | 'lg'
}) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const known = new Set<string>(LANGUAGES)
  const extras = value.filter((v) => !known.has(v))
  const options = [...LANGUAGES, ...extras].map((id) => ({ id, label: id }))
  const typed = query.trim()
  const [named] = typed ? normalizeLanguages([typed]) : []
  const q = typed.toLowerCase()
  const rows = (q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options).slice().sort(
    (a, b) => Number(b.label.toLowerCase().startsWith(q)) - Number(a.label.toLowerCase().startsWith(q)),
  )
  const canAddTyped = !!named && !options.some((o) => o.label.toLowerCase() === named.toLowerCase())
  const menu = [...rows.map((o) => ({ title: o.label, custom: false })), ...(canAddTyped ? [{ title: named, custom: true }] : [])]
  const lg = size === 'lg'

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

  const toggle = (title: string) => {
    const [id] = normalizeLanguages([title])
    if (!id) return
    onChange(value.some((v) => v.toLowerCase() === id.toLowerCase()) ? value.filter((v) => v.toLowerCase() !== id.toLowerCase()) : [...value, id])
    setQuery('')
    setActive(0)
    setOpen(false)
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setActive((a) => Math.min(a + 1, Math.max(menu.length - 1, 0)))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const row = open ? menu[active] : undefined
      if (row) toggle(row.title)
      else if (named) toggle(named)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="space-y-3">
      <div ref={box} className="relative">
        <div
          onClick={() => {
            input.current?.focus()
            setOpen(true)
          }}
          className={
            lg
              ? 'relative flex min-h-12 w-full cursor-text items-center rounded-xl border-2 border-gray-200 bg-white py-2 pl-3 pr-10 transition-colors duration-200 focus-within:border-primary'
              : 'relative flex min-h-9 w-full cursor-text items-center rounded-md border border-input bg-transparent py-1.5 pl-2 pr-8 shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50'
          }
        >
          <input
            ref={input}
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            value={query}
            maxLength={40}
            placeholder="Search languages…"
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={onKeyDown}
            autoFocus={autoFocus}
            className={
              lg
                ? 'min-w-32 flex-1 bg-transparent px-1 py-0.5 text-base outline-none placeholder:text-sm placeholder:text-muted-foreground'
                : 'min-w-32 flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground'
            }
          />
          <span className={`pointer-events-none absolute inset-y-0 flex items-center ${lg ? 'right-3' : 'right-2.5'}`}>
            <ChevronDown className={`size-4 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </span>
        </div>

        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            className="absolute z-50 mt-1.5 max-h-64 w-full overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
          >
            {menu.map((r, i) => {
              const on = value.some((v) => v.toLowerCase() === r.title.toLowerCase())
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
            {!menu.length && <li className="px-3 py-2 text-sm text-gray-500">Type a language to add it.</li>}
          </ul>
        )}
      </div>

      <ChipGroup options={options} value={value} onChange={onChange} />
    </div>
  )
}
