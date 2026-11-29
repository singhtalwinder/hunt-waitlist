'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

/** Re-renders the server page every few seconds until it stops rendering this component. */
export function RefreshPoller({ everyMs = 4000, maxTimes = 45 }: { everyMs?: number; maxTimes?: number }) {
  const router = useRouter()
  useEffect(() => {
    let n = 0
    const id = setInterval(() => {
      if (++n > maxTimes) return clearInterval(id)
      router.refresh()
    }, everyMs)
    return () => clearInterval(id)
  }, [router, everyMs, maxTimes])
  return null
}
