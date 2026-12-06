'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const LINKS = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/pipeline', label: 'Pipeline' },
  { href: '/admin/companies', label: 'Companies' },
  { href: '/admin/jobs', label: 'Jobs' },
  { href: '/admin/markets', label: 'Markets' },
  { href: '/admin/runs', label: 'Runs' },
  { href: '/admin/discovery', label: 'Review' },
  { href: '/admin/quarantine', label: 'Quarantine' },
  { href: '/admin/waitlist', label: 'Waitlist' },
  { href: '/admin/users', label: 'Users' },
  { href: '/admin/insights', label: 'Insights' },
  { href: '/admin/tracking', label: 'Tracking' },
]

export function AdminNav() {
  const path = usePathname()
  return (
    <nav className="flex gap-1 overflow-x-auto text-sm">
      {LINKS.map(({ href, label }) => {
        const active = href === '/admin' ? path === href : path.startsWith(href)
        return (
          <Link
            key={href}
            href={href}
            className={cn('rounded-md px-3 py-1.5 whitespace-nowrap transition-colors', active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100')}
          >
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
