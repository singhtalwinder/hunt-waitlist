'use client'

import { useId } from 'react'
import { CURRENCIES } from '@/lib/currency'

/**
 * One control: currency on the left, yearly amount on the right. A stacked "example" input plus a second
 * currency dropdown was easy to miss and, as a number field, often didn't take focus.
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
  const currencyId = useId()
  return (
    <div
      className={
        lg
          ? 'flex h-12 w-full items-stretch overflow-hidden rounded-xl border-2 border-gray-200 bg-white focus-within:border-primary'
          : 'flex h-9 w-full max-w-md items-stretch overflow-hidden rounded-md border border-input bg-transparent shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50'
      }
    >
      <label className="sr-only" htmlFor={currencyId}>
        Currency
      </label>
      <select
        id={currencyId}
        value={currency}
        onChange={(e) => e.target.value && onCurrency(e.target.value)}
        className={
          lg
            ? 'w-[5.75rem] shrink-0 cursor-pointer border-0 border-r border-gray-200 bg-transparent px-3 text-sm font-semibold text-gray-800 outline-none'
            : 'w-[5.75rem] shrink-0 cursor-pointer border-0 border-r border-gray-200 bg-transparent px-2 text-sm font-medium text-gray-800 outline-none'
        }
      >
        {CURRENCIES.map((c) => (
          <option key={c.id} value={c.id}>
            {c.id}
          </option>
        ))}
      </select>
      <input
        autoFocus={autoFocus}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="90000"
        aria-label="Annual salary expectation"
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
        className={
          lg
            ? 'min-w-0 flex-1 border-0 bg-transparent px-3 text-base outline-none placeholder:text-sm placeholder:text-gray-400'
            : 'min-w-0 flex-1 border-0 bg-transparent px-3 text-sm outline-none placeholder:text-muted-foreground'
        }
      />
      <span className="flex shrink-0 items-center pr-3 text-sm text-gray-500">a year</span>
    </div>
  )
}
