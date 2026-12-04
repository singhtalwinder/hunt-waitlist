'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import { cn } from '@/lib/utils'

const LINKS = [
  { href: '/app/matches', label: 'Matches' },
  { href: '/app/profile', label: 'Profile' },
  { href: '/app/settings', label: 'Settings' },
]

let navForced = false
const listeners = new Set<() => void>()

/** Onboarding hides the nav. Force it on while the matches skeleton is already showing, so the header does not pop in later. */
export function setAppNavForced(next: boolean) {
  if (navForced === next) return
  navForced = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function useAppNavForced() {
  return useSyncExternalStore(subscribe, () => navForced, () => false)
}

export function AppNav({ className }: { className?: string }) {
  const path = usePathname()
  const forced = useAppNavForced()
  if (path.startsWith('/app/onboarding') && !forced) return null
  const current = forced ? '/app/matches' : path
  return (
    <nav className={cn('-mx-1 flex gap-1 overflow-x-auto px-1 text-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden', className)}>
      {LINKS.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            'whitespace-nowrap rounded-full px-3.5 py-1.5 transition-colors',
            current.startsWith(href) ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100',
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}
