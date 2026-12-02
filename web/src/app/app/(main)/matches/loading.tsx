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
          <div className="flex items-center gap-2">
            <div className="h-10 w-20 rounded-full bg-gray-100" />
            <div className="h-10 w-20 rounded-full bg-gray-100" />
            <div className="h-10 w-72 max-w-full rounded-full bg-gray-100" />
          </div>
        </div>
        <div className="lg:grid lg:grid-cols-[minmax(17.5rem,24rem)_minmax(0,1fr)] lg:gap-4">
          <div className="space-y-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-[5.5rem] rounded-xl border border-gray-200 bg-white" />
            ))}
          </div>
          <div className="hidden h-[32rem] rounded-2xl border border-gray-200 bg-white lg:block" />
        </div>
      </div>
    </PageExit>
  )
}
