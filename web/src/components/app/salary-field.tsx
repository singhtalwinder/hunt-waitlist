'use client'

import { ChevronDown } from 'lucide-react'
import { useId } from 'react'
import { CURRENCIES } from '@/lib/currency'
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
  const box = lg
    ? 'h-12 rounded-xl border-2 border-gray-200 bg-white text-base transition-colors duration-200 focus:border-primary focus:outline-none'
    : 'h-9 rounded-md border border-input bg-white text-sm shadow-xs outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/50'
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
        <div className="relative shrink-0">
          <label className="sr-only" htmlFor={currencyId}>
            Currency
          </label>
          <select
            id={currencyId}
            value={currency}
            onChange={(e) => e.target.value && onCurrency(e.target.value)}
            className={cn(box, 'w-[6.75rem] cursor-pointer appearance-none py-0 pl-3 pr-8 font-semibold text-gray-800')}
          >
            {CURRENCIES.map((c) => (
              <option key={c.id} value={c.id} title={c.label}>
                {c.id}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
        </div>
      </div>
    </div>
  )
}
