import { PageExit } from '@/components/motion/page-transition'

export default function MatchesLoading() {
  return (
    <PageExit>
      <div className="flex flex-col items-center justify-center gap-4 py-24 text-center" role="status" aria-live="polite">
        <div className="size-10 animate-spin rounded-full border-4 border-orange-100 border-t-primary" aria-hidden />
        <p className="font-hunt text-lg font-bold text-gray-900">Loading your matches…</p>
      </div>
    </PageExit>
  )
}
