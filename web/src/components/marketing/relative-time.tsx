'use client'

import { useSyncExternalStore } from 'react'

export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

function subscribe(onChange: () => void) {
  const id = setInterval(onChange, 60_000)
  return () => clearInterval(id)
}
// Snapshot is stable within a minute so React only re-renders on the tick.
const minuteNow = () => Math.floor(Date.now() / 60_000) * 60_000
const serverNow = () => null

/** Ticks on the client so a cached page never shows a stale "x minutes ago". */
export function RelativeTime({ iso }: { iso: string }) {
  const now = useSyncExternalStore(subscribe, minuteNow, serverNow)
  // On the server (and first paint) render the absolute date, so cached HTML is never wrong.
  return (
    <time dateTime={iso} suppressHydrationWarning>
      {now === null ? new Date(iso).toISOString().slice(0, 10) : timeAgo(iso, now)}
    </time>
  )
}
