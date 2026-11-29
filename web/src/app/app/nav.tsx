'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const LINKS = [
  { href: '/app/matches', label: 'Matches' },
  { href: '/app/profile', label: 'Profile' },
  { href: '/app/settings', label: 'Settings' },
]

export function AppNav() {
  const path = usePathname()
  if (path.startsWith('/app/onboarding')) return null
  return (
    <nav className="flex gap-1 text-sm">
      {LINKS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            'rounded-full px-3.5 py-1.5 transition-colors',
            path.startsWith(href) ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
