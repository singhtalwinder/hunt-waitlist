'use client'

import { useEffect, useState } from 'react'

export interface ProfileNavItem {
  id: string
  label: string
}

/**
 * Jump links for the long profile page. A sidebar on wide screens (sticky, follows the section being read) and
 * a scrolling row of pills on small ones. Items whose section isn't on the page (for example career
 * suggestions, which only appear sometimes) are left out.
 */
export function ProfileNav({ items }: { items: ProfileNavItem[] }) {
  const [present, setPresent] = useState(items)
  const [active, setActive] = useState(items[0]?.id ?? '')

  useEffect(() => {
    const update = () => {
      const found = items.filter((i) => document.getElementById(i.id))
      setPresent((prev) => (prev.length === found.length && prev.every((p, n) => p.id === found[n].id) ? prev : found))
      // The last section whose top has passed a line just under the sticky header; at the very bottom, the last one.
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4
      let current = found[0]?.id ?? ''
      for (const { id } of found) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= 140) current = id
      }
      setActive(atBottom && found.length ? found[found.length - 1].id : current)
    }
    // After the first paint, so the sections exist; also keeps this off the effect's synchronous path.
    const raf = requestAnimationFrame(update)
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [items])

  const go = (e: React.MouseEvent, id: string) => {
    e.preventDefault()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    history.replaceState(null, '', `#${id}`)
    setActive(id)
  }

  return (
    <nav aria-label="Profile sections" className="lg:sticky lg:top-24">
      {/* Small screens */}
      <ul className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden">
        {present.map((i) => (
          <li key={i.id} className="shrink-0">
            <a
              href={`#${i.id}`}
              onClick={(e) => go(e, i.id)}
              aria-current={active === i.id ? 'true' : undefined}
              className={`block rounded-full border px-3.5 py-1.5 text-sm transition-colors duration-200 ${
                active === i.id ? 'border-primary bg-orange-50 font-medium text-primary' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
              }`}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>

      {/* Wide screens */}
      <ul className="hidden space-y-1 border-l border-gray-200 lg:block">
        {present.map((i) => (
          <li key={i.id}>
            <a
              href={`#${i.id}`}
              onClick={(e) => go(e, i.id)}
              aria-current={active === i.id ? 'true' : undefined}
              className={`-ml-px block border-l-2 py-1.5 pl-4 text-sm transition-colors duration-200 ${
                active === i.id ? 'border-primary font-medium text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-800'
              }`}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
