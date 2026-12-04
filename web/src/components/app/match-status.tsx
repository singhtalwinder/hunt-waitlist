'use client'

import { useEffect, useState, useTransition } from 'react'
import { retryMatch } from '@/app/app/actions'
import { RefreshPoller } from './refresh-poller'

/** How long after a retry we give the new run before saying it is stuck again. The stall clock is 6 minutes. */
const RETRY_GRACE_MS = 180_000
/** Keep polling for as long as the server will still treat this as "in progress" (6 minutes at 4s). */
const POLL_TIMES = 90

/**
 * Shown while a new account's first matches are being found. Matching normally takes under a minute, so if it has
 * run well past that (`stalled`) the run died, and a spinner would never end. Offer a retry instead.
 */
export function MatchStatus({ stalled }: { stalled: boolean }) {
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  // The page re-renders itself while polling, so this component keeps its state; time the retry out ourselves.
  useEffect(() => {
    if (!retrying) return
    const id = setTimeout(() => setRetrying(false), RETRY_GRACE_MS)
    return () => clearTimeout(id)
  }, [retrying])

  const retry = () =>
    start(async () => {
      setError(null)
      const res = await retryMatch().catch(() => ({ ok: false, message: 'We could not start matching. Try again in a moment.' }))
      if (res.ok) setRetrying(true)
      else setError(res.message)
    })

  if (stalled && !retrying) {
    return (
      <div className="fade-up rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center sm:p-10">
        <RefreshPoller everyMs={10_000} />
        <h2 className="font-hunt text-xl font-bold text-amber-950">This is taking longer than it should</h2>
        <p className="mx-auto mt-2 max-w-md text-amber-900">Finding your matches didn&apos;t finish. Your profile is saved, so nothing is lost. Trying again usually fixes it.</p>
        {error && <p className="mx-auto mt-3 max-w-md rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <button
          type="button"
          onClick={retry}
          disabled={pending}
          className="mt-5 rounded-full bg-primary px-6 py-2.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-[background-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:bg-orange-600 active:scale-95 disabled:opacity-50"
        >
          {pending ? 'Starting…' : 'Try again'}
        </button>
      </div>
    )
  }

  return (
    <div className="fade-up rounded-2xl border border-gray-200 bg-white p-6 text-center sm:p-10">
      <RefreshPoller everyMs={4000} maxTimes={POLL_TIMES} />
      <div className="mx-auto mb-6 size-12 animate-spin rounded-full border-4 border-orange-100 border-t-primary" />
      <h2 className="font-hunt text-xl font-bold">{retrying ? 'Trying again…' : 'Finding your matches…'}</h2>
      <p className="mt-2 text-gray-600">We&apos;re reading through every open role at our companies for you. This takes about a minute.</p>
    </div>
  )
}
