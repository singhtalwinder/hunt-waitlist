'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { cn } from '@/lib/utils'
import { RANGES, parseRange } from '@/lib/analytics/range'

const TABS = [
  { href: '/admin/tracking', label: 'Funnel' },
  { href: '/admin/tracking/people', label: 'People' },
  { href: '/admin/tracking/matches', label: 'Matches' },
  { href: '/admin/tracking/devices', label: 'Devices' },
  { href: '/admin/tracking/places', label: 'Places' },
  { href: '/admin/tracking/activity', label: 'Activity' },
]

export function TrackingNav() {
  const path = usePathname()
  const search = useSearchParams()
  const range = parseRange(search.get('range') ?? undefined)
  const qs = range === '7d' ? '' : `?range=${range}`

  return (
    <div className="flex flex-wrap items-center gap-3">
      <nav className="flex gap-1 overflow-x-auto text-sm">
        {TABS.map((tab) => {
          const active = tab.href === '/admin/tracking' ? path === tab.href : path.startsWith(tab.href)
          return (
            <Link
              key={tab.href}
              href={`${tab.href}${qs}`}
              className={cn(
                'rounded-md px-3 py-1.5 whitespace-nowrap transition-colors',
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>
      <nav className="flex gap-1 rounded-lg bg-slate-100 p-0.5 text-sm">
        {RANGES.map((r) => {
          const params = new URLSearchParams(search.toString())
          if (r.id === '7d') params.delete('range')
          else params.set('range', r.id)
          const extra = params.toString()
          return (
            <Link
              key={r.id}
              href={extra ? `${path}?${extra}` : path}
              className={cn('rounded-md px-2.5 py-1', range === r.id ? 'bg-white font-medium text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')}
            >
              {r.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
