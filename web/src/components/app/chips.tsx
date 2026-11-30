'use client'

import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ChipOption<T extends string> {
  id: T
  label: string
}

export function ChipGroup<T extends string>({
  options,
  value,
  onChange,
  max,
  className,
}: {
  options: readonly ChipOption<T>[]
  value: T[]
  onChange: (next: T[]) => void
  max?: number
  className?: string
}) {
  const toggle = (id: T) => {
    if (value.includes(id)) onChange(value.filter((v) => v !== id))
    else if (!max || value.length < max) onChange([...value, id])
    else if (max === 1) onChange([id])
  }
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {options.map((o, i) => {
        const on = value.includes(o.id)
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(o.id)}
            style={{ '--i': i } as React.CSSProperties}
            className={cn(
              'fade-up inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-[color,background-color,border-color,transform] duration-200 ease-[var(--ease-out-expo)] active:scale-95',
              on ? 'border-primary bg-orange-50 text-gray-900' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300',
            )}
          >
            {on && <Check className="pop-in size-3.5 text-primary" strokeWidth={3} />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

function Indicator({ on, multi }: { on: boolean; multi?: boolean }) {
  return (
    <span
      className={cn(
        'flex size-5 shrink-0 items-center justify-center border-2 transition-[background-color,border-color] duration-200 ease-[var(--ease-out-expo)]',
        multi ? 'rounded-md' : 'rounded-full',
        on ? (multi ? 'border-primary bg-primary' : 'border-primary') : 'border-gray-300',
      )}
    >
      {on && (multi ? <Check className="pop-in size-3.5 text-white" strokeWidth={3} /> : <span className="pop-in size-2.5 rounded-full bg-primary" />)}
    </span>
  )
}

/** `other.value` is null while "Other" is off, and the text they have typed (possibly empty) while it is on. */
export interface OtherAnswer {
  value: string | null
  onChange: (next: string | null) => void
  placeholder?: string
}

export function OptionList<T extends string>({
  options,
  value,
  onChange,
  multi,
  max,
  other,
}: {
  options: readonly ChipOption<T>[]
  value: T[]
  onChange: (next: T[]) => void
  multi?: boolean
  max?: number
  other?: OtherAnswer
}) {
  const otherOn = other?.value != null
  // Long lists (company types, dealbreakers) go two across on wider screens so a whole question fits without scrolling.
  const columns = options.length > 5
  const row = 'fade-up flex w-full items-center gap-3 rounded-xl border-2 px-4 py-2.5 text-left transition-[background-color,border-color,transform] duration-200 ease-[var(--ease-out-expo)] active:scale-[0.99]'
  return (
    <div className={cn('gap-2', columns ? 'grid sm:grid-cols-2' : 'flex flex-col')}>
      {options.map((o, i) => {
        const on = value.includes(o.id)
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => {
              if (!multi) return onChange([o.id])
              if (on) onChange(value.filter((v) => v !== o.id))
              else if (!max || value.length < max) onChange([...value, o.id])
            }}
            style={{ '--i': i } as React.CSSProperties}
            className={cn(row, on ? 'border-primary bg-orange-50' : 'border-gray-200 bg-white hover:border-gray-300')}
          >
            <Indicator on={on} multi={multi} />
            <span className={cn('font-medium leading-snug transition-colors duration-200', on ? 'text-gray-900' : 'text-gray-700')}>{o.label}</span>
          </button>
        )
      })}
      {other && (
        <div
          style={{ '--i': options.length } as React.CSSProperties}
          className={cn(row, 'active:scale-100', columns && 'sm:col-span-2', otherOn ? 'border-primary bg-orange-50' : 'border-gray-200 bg-white hover:border-gray-300')}
        >
          <button type="button" aria-pressed={otherOn} onClick={() => other.onChange(otherOn ? null : '')} className="flex items-center gap-3 text-left">
            <Indicator on={otherOn} multi={multi} />
            <span className={cn('font-medium', otherOn ? 'text-gray-900' : 'text-gray-700')}>Other</span>
          </button>
          {otherOn && (
            <input
              autoFocus
              value={other.value ?? ''}
              maxLength={160}
              placeholder={other.placeholder ?? 'Tell us in your own words'}
              onChange={(e) => other.onChange(e.target.value)}
              className="fade-up min-w-0 flex-1 border-b-2 border-gray-300 bg-transparent py-0.5 text-base outline-none transition-colors duration-200 focus:border-primary"
            />
          )}
        </div>
      )}
    </div>
  )
}
