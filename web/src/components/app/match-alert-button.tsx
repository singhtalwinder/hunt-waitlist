'use client'

import { Bell, Check } from 'lucide-react'
import { useState, useTransition } from 'react'
import { setMatchAlert } from '@/app/app/actions'

/**
 * Empty-state button: asks us to email when new roles fit their preferences (9am or 6pm their time, and only when there is something new). Can be undone. Sized to sit
 * beside the primary button (same height), and it only reports an error as a line under the pair.
 */
export function MatchAlertButton({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const change = (next: boolean) =>
    start(async () => {
      setError(null)
      setOn(next)
      const res = await setMatchAlert(next).catch(() => ({ ok: false, message: 'We could not save that. Try again in a moment.' }))
      if (!res.ok) {
        setOn(!next)
        setError(res.message)
      }
    })

  return (
    <>
      {on ? (
        <span key="on" className="fade-up inline-flex h-10 items-center gap-2 rounded-full border-2 border-green-200 bg-green-50 pl-4 pr-3 text-sm font-semibold text-green-800">
          <Check className="pop-in size-4" strokeWidth={3} /> We&apos;ll email you
          <button
            type="button"
            disabled={pending}
            onClick={() => change(false)}
            className="ml-1 text-xs font-medium text-green-700/80 underline-offset-2 transition-colors duration-200 hover:text-green-900 hover:underline disabled:opacity-50"
          >
            Undo
          </button>
        </span>
      ) : (
        <button
          key="off"
          type="button"
          disabled={pending}
          onClick={() => change(true)}
          title="We'll email you when more jobs fit your preferences, at most twice a day. Turn it off any time."
          className="fade-up inline-flex h-10 items-center gap-2 rounded-full border-2 border-gray-200 bg-white px-5 text-sm font-semibold text-gray-900 transition-[border-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:border-gray-300 active:scale-95 disabled:opacity-50"
        >
          <Bell className="size-4 text-primary" /> Notify me
        </button>
      )}
      {error && <p className="fade-up basis-full text-sm text-red-700">{error}</p>}
    </>
  )
}
