import { PageExit } from '@/components/motion/page-transition'

export default function MatchesLoading() {
  return (
    <PageExit>
      <div className="animate-pulse" aria-busy="true" aria-label="Loading your matches">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <div className="h-8 w-48 rounded-md bg-gray-200" />
            <div className="h-4 w-72 max-w-full rounded-md bg-gray-100" />
          </div>
          <div className="h-9 w-72 max-w-full rounded-full bg-gray-100" />
        </div>
        <div className="mb-5 flex flex-wrap gap-2">
          <div className="h-7 w-24 rounded-full bg-gray-100" />
          <div className="h-7 w-20 rounded-full bg-gray-100" />
          <div className="h-7 w-28 rounded-full bg-gray-100" />
        </div>
        <div className="space-y-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-40 rounded-2xl border border-gray-200 bg-white" />
          ))}
        </div>
      </div>
    </PageExit>
  )
}
