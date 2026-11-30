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
      {options.map((o) => {
        const on = value.includes(o.id)
        return (
          <button
            key={o.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(o.id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-sm transition-colors',
              on ? 'border-primary bg-orange-50 text-gray-900' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300',
            )}
          >
            {on && <Check className="size-3.5 text-primary" strokeWidth={3} />}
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
        'flex size-6 shrink-0 items-center justify-center border-2 transition-all',
        multi ? 'rounded-md' : 'rounded-full',
        on ? (multi ? 'border-primary bg-primary' : 'border-primary') : 'border-gray-300',
      )}
    >
      {on && (multi ? <Check className="size-4 text-white" strokeWidth={3} /> : <span className="size-3 rounded-full bg-primary" />)}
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
  return (
    <div className="space-y-3">
      {options.map((o) => {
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
            className={cn(
              'flex w-full items-center gap-4 rounded-xl border-2 p-4 text-left transition-all',
              on ? 'border-primary bg-orange-50' : 'border-gray-200 bg-white hover:border-gray-300',
            )}
          >
            <Indicator on={on} multi={multi} />
            <span className={cn('font-medium', on ? 'text-gray-900' : 'text-gray-700')}>{o.label}</span>
          </button>
        )
      })}
      {other && (
        <div
          className={cn(
            'flex w-full items-center gap-4 rounded-xl border-2 p-4 transition-all',
            otherOn ? 'border-primary bg-orange-50' : 'border-gray-200 bg-white hover:border-gray-300',
          )}
        >
          <button type="button" aria-pressed={otherOn} onClick={() => other.onChange(otherOn ? null : '')} className="flex items-center gap-4 text-left">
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
              className="min-w-0 flex-1 border-b-2 border-gray-300 bg-transparent py-1 text-base outline-none focus:border-primary"
            />
          )}
        </div>
      )}
    </div>
  )
}
