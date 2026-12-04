'use client'

import { useState } from 'react'
import { LANGUAGES, normalizeLanguages } from '@/lib/candidate/profile'
import { Input } from '@/components/ui/input'
import { ChipGroup } from './chips'

/**
 * Spoken languages: common chips plus anything they type. Programming languages are dropped on add.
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
  const [query, setQuery] = useState('')
  const known = new Set<string>(LANGUAGES)
  const extras = value.filter((v) => !known.has(v))
  const options = [...LANGUAGES, ...extras].map((id) => ({ id, label: id }))

  const addTyped = () => {
    const [named] = normalizeLanguages([query])
    if (!named) return setQuery('')
    if (!value.some((v) => v.toLowerCase() === named.toLowerCase())) onChange([...value, named])
    setQuery('')
  }

  return (
    <div className="space-y-3">
      <ChipGroup options={options} value={value} onChange={onChange} />
      <div className="flex items-center gap-2">
        <Input
          autoFocus={autoFocus}
          value={query}
          maxLength={40}
          placeholder="Another language…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            addTyped()
          }}
          className={size === 'lg' ? 'h-11 max-w-64 rounded-xl border-2 px-4 text-base placeholder:text-sm' : 'h-9 max-w-56'}
        />
        <button
          type="button"
          disabled={!query.trim()}
          onClick={addTyped}
          className={`${size === 'lg' ? 'h-11' : 'h-9'} rounded-full px-4 text-sm font-semibold text-primary disabled:text-gray-300`}
        >
          Add
        </button>
      </div>
    </div>
  )
}
