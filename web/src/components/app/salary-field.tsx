'use client'

import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { CURRENCIES, isCurrency } from '@/lib/currency'
import { cn } from '@/lib/utils'

/**
 * Amount and currency sit on one row so both are obvious to fill in. The yearly/tax note sits under the
 * number, not beside it, which used to make the amount look like a label instead of an input.
 */
export function SalaryField({
  amount,
  currency,
  onAmount,
  onCurrency,
  onEnter,
  autoFocus,
  size = 'default',
}: {
  amount: number | null
  currency: string
  onAmount: (n: number | null) => void
  onCurrency: (code: string) => void
  onEnter?: () => void
  autoFocus?: boolean
  size?: 'default' | 'lg'
}) {
  const lg = size === 'lg'
  const amountId = useId()
  const currencyId = useId()
  const listId = useId()
  const boxRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const selected = isCurrency(currency) ? currency.toUpperCase() : 'USD'
  const box = lg
    ? 'h-12 rounded-xl border-2 border-gray-200 bg-white text-base transition-colors duration-200 focus:border-primary focus:outline-none'
    : 'h-9 rounded-md border border-input bg-white text-sm shadow-xs outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/50'

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  return (
    <div className={lg ? 'w-full' : 'w-full max-w-md'}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <label className="sr-only" htmlFor={amountId}>
            Annual salary expectation
          </label>
          <input
            id={amountId}
            autoFocus={autoFocus}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder="e.g. 90000"
            value={amount == null ? '' : String(amount)}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^\d]/g, '')
              if (raw === '') return onAmount(null)
              const n = Number(raw)
              onAmount(Number.isFinite(n) && n > 0 ? n : null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                onEnter?.()
              }
            }}
            className={cn(box, 'w-full px-3 text-gray-900 placeholder:text-gray-400')}
          />
          <p className="mt-1.5 text-sm text-gray-500">a year, before tax</p>
        </div>
        <div ref={boxRef} className="relative shrink-0">
          <label className="sr-only" htmlFor={currencyId}>
            Currency
          </label>
          <button
            id={currencyId}
            type="button"
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
            className={cn(box, 'flex w-[6.75rem] items-center justify-between gap-1 py-0 pl-3 pr-2.5 font-semibold text-gray-800')}
          >
            <span>{selected}</span>
            <ChevronDown className={cn('size-4 shrink-0 text-gray-400 transition-transform duration-200', open && 'rotate-180')} />
          </button>
          {open && (
            <ul
              id={listId}
              role="listbox"
              aria-label="Currency"
              className="absolute right-0 z-50 mt-1.5 max-h-64 w-56 overflow-auto rounded-xl border border-gray-200 bg-white p-1 shadow-lg"
            >
              {CURRENCIES.map((c) => {
                const on = c.id === selected
                return (
                  <li
                    key={c.id}
                    role="option"
                    aria-selected={on}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onCurrency(c.id)
                      setOpen(false)
                    }}
                    className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm', on && 'bg-gray-100')}
                  >
                    <span className="truncate text-gray-800">{c.label}</span>
                    {on && <Check className="size-4 shrink-0 text-primary" />}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
