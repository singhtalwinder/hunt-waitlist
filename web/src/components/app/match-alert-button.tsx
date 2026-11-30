'use client'

import { Bell, Check } from 'lucide-react'
import { useState, useTransition } from 'react'
import { setMatchAlert } from '@/app/app/actions'

/** Empty-state button: asks us to email once when new roles fit their preferences. Can be undone. */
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
    <div className="mt-3">
      {on ? (
        <div key="on" className="fade-up inline-flex flex-col items-center gap-1">
          <p className="inline-flex items-center gap-2 rounded-full bg-green-50 px-4 py-2 text-sm font-medium text-green-800">
            <Check className="pop-in size-4" strokeWidth={3} /> We&apos;ll email you when there&apos;s more
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() => change(false)}
            className="text-xs text-gray-500 underline-offset-2 transition-colors duration-200 hover:text-gray-900 hover:underline disabled:opacity-50"
          >
            Turn off
          </button>
        </div>
      ) : (
        <div key="off" className="fade-up flex flex-col items-center gap-1.5">
          <button
            type="button"
            disabled={pending}
            onClick={() => change(true)}
            className="inline-flex items-center gap-2 rounded-full border-2 border-gray-200 bg-white px-5 py-2.5 font-semibold text-gray-900 transition-[border-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:border-gray-300 active:scale-95 disabled:opacity-50"
          >
            <Bell className="size-4 text-primary" /> Notify me about new jobs
          </button>
          <p className="text-xs text-gray-500">We&apos;ll email you once, when there are more jobs that fit your preferences.</p>
        </div>
      )}
      {error && <p className="fade-up mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}
