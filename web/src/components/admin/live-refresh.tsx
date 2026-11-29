'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

export function LiveRefresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter()
  const [on, setOn] = useState(true)

  useEffect(() => {
    if (!on) return
    const id = setInterval(() => router.refresh(), seconds * 1000)
    return () => clearInterval(id)
  }, [on, router, seconds])

  return (
    <button
      type="button"
      onClick={() => setOn((v) => !v)}
      className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
    >
      <span className={`h-2 w-2 rounded-full ${on ? 'animate-pulse bg-emerald-500' : 'bg-slate-300'}`} />
      {on ? `Live · ${seconds}s` : 'Paused'}
    </button>
  )
}
