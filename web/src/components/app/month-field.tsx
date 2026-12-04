'use client'

import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useId, useState, useRef } from 'react'
import { MONTH_MAX, MONTH_MIN, toMonthInput } from '@/lib/candidate/history'
import { cn } from '@/lib/utils'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

function parseYm(raw: string): { y: number; m: number } | null {
  const v = toMonthInput(raw)
  if (!v) return null
  const [y, m] = v.split('-').map(Number)
  return y && m ? { y, m } : null
}

function ym(y: number, m: number) {
  return `${y}-${String(m).padStart(2, '0')}`
}

function formatMonth(raw: string) {
  const p = parseYm(raw)
  return p ? `${MONTHS[p.m - 1]} ${p.y}` : ''
}

function inRange(y: number, m: number, min: { y: number; m: number }, max: { y: number; m: number }) {
  const n = y * 12 + m
  return n >= min.y * 12 + min.m && n <= max.y * 12 + max.m
}

export function MonthField({
  value,
  onChange,
  disabled,
  min,
  max,
  required,
  id,
  invalid,
  placeholder = 'Mar 2021',
}: {
  value: string
  onChange: (next: string) => void
  disabled?: boolean
  min?: string
  max?: string
  required?: boolean
  id?: string
  invalid?: boolean
  placeholder?: string
}) {
  const labelId = useId()
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [yearMode, setYearMode] = useState(false)
  const selected = parseYm(value)
  const minP = parseYm(min ?? '') ?? parseYm(MONTH_MIN) ?? { y: 1950, m: 1 }
  const maxP = parseYm(max ?? '') ?? parseYm(MONTH_MAX) ?? { y: new Date().getFullYear() + 1, m: 12 }
  const [year, setYear] = useState(selected?.y ?? Math.min(maxP.y, new Date().getFullYear()))
  const [yearPage, setYearPage] = useState(minP.y)

  const pageFor = (y: number) => minP.y + Math.floor((y - minP.y) / 12) * 12

  // Follow the value when it changes from outside (adjusting state during render, not in an effect).
  const [seenValue, setSeenValue] = useState(value)
  if (value !== seenValue) {
    setSeenValue(value)
    if (selected) setYear(selected.y)
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (yearMode) setYearMode(false)
      else setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, yearMode])

  const pick = (m: number) => {
    onChange(ym(year, m))
    setOpen(false)
  }

  const shown = formatMonth(value)

  return (
    <div ref={box} className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={labelId}
        aria-invalid={invalid || undefined}
        onClick={() => {
          const next = selected?.y ?? Math.min(maxP.y, Math.max(minP.y, new Date().getFullYear()))
          setYear(next)
          setYearPage(pageFor(next))
          setYearMode(false)
          setOpen((o) => !o)
        }}
        className={cn(
          'flex h-9 w-full min-w-0 items-center rounded-md border border-input bg-transparent px-3 py-1 text-left text-sm shadow-xs outline-none',
          'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
          'disabled:cursor-not-allowed disabled:opacity-50',
          open && 'border-ring ring-[3px] ring-ring/50',
          invalid && 'border-destructive',
        )}
      >
        <span id={labelId} className={cn('min-w-0 flex-1 truncate', shown ? 'text-gray-900' : 'text-gray-400')}>
          {shown || placeholder}
        </span>
        <Calendar className="size-4 shrink-0 text-gray-400" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Choose month"
          className="absolute z-50 mt-1.5 w-[min(100%,18rem)] rounded-xl border border-gray-200 bg-white p-3 shadow-lg shadow-gray-900/10"
        >
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              aria-label={yearMode ? 'Previous years' : 'Previous year'}
              disabled={yearMode ? yearPage <= minP.y : year <= minP.y}
              onClick={() => (yearMode ? setYearPage((p) => p - 12) : setYear((y) => y - 1))}
              className="flex size-8 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-orange-50 hover:text-primary disabled:opacity-30"
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              type="button"
              aria-label={yearMode ? 'Back to months' : 'Choose year'}
              onClick={() => {
                if (yearMode) setYearMode(false)
                else {
                  setYearPage(pageFor(year))
                  setYearMode(true)
                }
              }}
              className="rounded-lg px-2 py-1 font-hunt text-base font-bold text-gray-900 transition-colors hover:bg-orange-50 hover:text-primary"
            >
              {yearMode ? `${yearPage}–${Math.min(yearPage + 11, maxP.y)}` : year}
            </button>
            <button
              type="button"
              aria-label={yearMode ? 'Next years' : 'Next year'}
              disabled={yearMode ? yearPage + 11 >= maxP.y : year >= maxP.y}
              onClick={() => (yearMode ? setYearPage((p) => p + 12) : setYear((y) => y + 1))}
              className="flex size-8 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-orange-50 hover:text-primary disabled:opacity-30"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>
          {yearMode ? (
            <div className="grid grid-cols-3 gap-1.5">
              {Array.from({ length: 12 }, (_, i) => yearPage + i).map((y) => {
                const on = y === year
                const allowed = y >= minP.y && y <= maxP.y
                return (
                  <button
                    key={y}
                    type="button"
                    disabled={!allowed}
                    onClick={() => {
                      setYear(y)
                      setYearMode(false)
                    }}
                    className={cn(
                      'h-9 rounded-lg text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30',
                      on ? 'bg-primary text-white' : 'text-gray-700 hover:bg-orange-50 hover:text-gray-900',
                    )}
                  >
                    {y}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {MONTHS.map((label, i) => {
                const m = i + 1
                const on = selected?.y === year && selected.m === m
                const allowed = inRange(year, m, minP, maxP)
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={!allowed}
                    onClick={() => pick(m)}
                    className={cn(
                      'h-9 rounded-lg text-sm font-medium transition-[background-color,color,transform] duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30',
                      on ? 'bg-primary text-white' : 'text-gray-700 hover:bg-orange-50 hover:text-gray-900',
                    )}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          )}
          {!!value && !required && (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
              className="mt-2 w-full rounded-lg py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-800"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  )
}
