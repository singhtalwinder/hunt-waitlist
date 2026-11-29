'use client'

import { useRouter } from 'next/navigation'
import type { MouseEvent, ReactNode } from 'react'

/** Whole-row click goes to the company admin page. Nested <a> tags keep their own targets. */
export function CompanyRow({ href, children }: { href: string; children: ReactNode }) {
  const router = useRouter()

  function onClick(event: MouseEvent<HTMLTableRowElement>) {
    const target = event.target as HTMLElement
    if (target.closest('a, button, input, select, textarea, label')) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
    router.push(href)
  }

  return (
    <tr className="cursor-pointer hover:bg-slate-50" onClick={onClick}>
      {children}
    </tr>
  )
}
