import { Suspense } from 'react'
import { LiveRefresh } from '@/components/admin/live-refresh'
import { TrackingNav } from './nav'

export default function TrackingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mb-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Tracking</h1>
            <p className="mt-1 text-sm text-slate-500">Candidate funnel, job matches, devices, places, and session metadata.</p>
          </div>
          <LiveRefresh seconds={15} />
        </div>
        <div className="mt-4">
          <Suspense fallback={null}>
            <TrackingNav />
          </Suspense>
        </div>
      </div>
      {children}
    </>
  )
}
