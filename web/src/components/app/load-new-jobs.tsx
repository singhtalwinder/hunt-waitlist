'use client'

import { useRouter } from 'next/navigation'
import { ArrowRight, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState, useTransition } from 'react'
import { loadNewJobs } from '@/app/app/actions'
import { cn } from '@/lib/utils'

const POLL_MS = 3000
/** A run normally takes well under a minute. After this we stop waiting and say so, instead of spinning forever. */
const GIVE_UP_MS = 180_000

/**
 * The first row of the "For you" list. Matching only runs when someone asks (or right before we email them), so this
 * is how a logged-in person pulls in what was posted since they last looked. The page's `last_matched_at` moves when a
 * run finishes (even one that finds nothing), which is how we know to stop waiting; the poll re-renders the page so
 * new matches appear as they land.
 */
export function LoadNewJobs({ lastMatchedAt, className }: { lastMatchedAt: string | null; className?: string }) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [waiting, setWaiting] = useState(false)
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const baseline = useRef<string | null>(null)

  useEffect(() => {
    if (!waiting) return
    const started = Date.now()
    const id = setInterval(() => {
      if (Date.now() - started > GIVE_UP_MS) {
        clearInterval(id)
        setWaiting(false)
        setNote({ tone: 'error', text: 'Still working on it. Check back in a minute.' })
        return
      }
      router.refresh()
    }, POLL_MS)
    return () => clearInterval(id)
  }, [waiting, router])

  // The run is done once the server reports a newer "last matched" than when we started.
  useEffect(() => {
    if (!waiting || lastMatchedAt === baseline.current) return
    setWaiting(false)
    setNote({ tone: 'ok', text: 'Up to date.' })
  }, [lastMatchedAt, waiting])

  const click = () =>
    start(async () => {
      setNote(null)
      baseline.current = lastMatchedAt
      const res = await loadNewJobs().catch(() => ({ ok: false, message: 'We could not start looking. Try again in a moment.' }))
      if (res.ok) setWaiting(true)
      else setNote({ tone: 'error', text: res.message })
    })

  const busy = pending || waiting
  return (
    <div className={className}>
      <button
        type="button"
        onClick={click}
        disabled={busy}
        aria-busy={busy}
        className={cn(
          'press fade-up group relative flex w-full items-center gap-3 overflow-hidden rounded-xl bg-gradient-to-br from-orange-500 to-primary p-3.5 text-left text-white shadow-lg shadow-orange-500/30 outline-none ring-1 ring-inset ring-white/20 transition-[box-shadow,transform,filter] duration-200 ease-[var(--ease-out-expo)] focus-visible:ring-2 focus-visible:ring-gray-900 sm:p-4',
          busy ? 'cursor-wait brightness-95' : 'hover:-translate-y-0.5 hover:shadow-xl hover:shadow-orange-500/40 active:translate-y-0',
        )}
      >
        {/* A soft highlight in the corner, so the flat colour has some depth. */}
        <span aria-hidden className="pointer-events-none absolute -right-8 -top-10 size-28 rounded-full bg-white/15 blur-2xl" />
        <span className="relative flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/20 ring-1 ring-inset ring-white/25">
          <RefreshCw className={cn('size-[18px] transition-transform duration-500 group-hover:rotate-180', busy && 'animate-spin group-hover:rotate-0')} strokeWidth={2.25} />
        </span>
        <span className="relative min-w-0 flex-1">
          <span className="block font-hunt text-base font-bold leading-5">{busy ? 'Looking for new jobs…' : 'Load new jobs'}</span>
          <span className="block text-sm text-white/85">{busy ? 'Checking what was posted since last time.' : 'See roles posted since last time.'}</span>
        </span>
        {!busy && <ArrowRight className="relative size-4 shrink-0 text-white/80 transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2.5} />}
      </button>
      {note && (
        <p role="status" className={cn('mt-1.5 px-1 text-xs', note.tone === 'error' ? 'text-red-600' : 'text-gray-500')}>
          {note.text}
        </p>
      )}
    </div>
  )
}
