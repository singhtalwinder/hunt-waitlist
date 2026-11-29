'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { skipResume } from '@/app/app/actions'

const STEPS = ['Reading your resume', 'Pulling out your experience and skills', 'Working out your level', 'Getting your profile ready']

/** Polls until the parse-resume task finishes; the server page decides what comes next. */
export function ParseWaiting() {
  const router = useRouter()
  const [tick, setTick] = useState(0)
  const [pending, start] = useTransition()

  useEffect(() => {
    const id = setInterval(() => {
      setTick((t) => t + 1)
      router.refresh()
    }, 3000)
    return () => clearInterval(id)
  }, [router])

  const slow = tick > 30
  return (
    <div className="py-10 text-center">
      <div className="mx-auto mb-8 size-14 animate-spin rounded-full border-4 border-orange-100 border-t-primary" />
      <h1 className="font-hunt text-2xl font-bold text-black">{STEPS[Math.min(STEPS.length - 1, Math.floor(tick / 2))]}…</h1>
      <p className="mt-3 text-gray-600">This usually takes 10–30 seconds.</p>
      {slow && (
        <div className="mt-8 rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
          This is taking longer than usual.{' '}
          <button className="font-medium text-primary hover:underline" disabled={pending} onClick={() => start(async () => void (await skipResume()))}>
            Fill in your profile yourself
          </button>{' '}
          and we&apos;ll add the resume details when they&apos;re ready.
        </div>
      )}
    </div>
  )
}
