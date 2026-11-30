import { PageExit } from '@/components/motion/page-transition'

/** Shown the instant a link is clicked, for profile and settings (matches has its own). */
export default function MainLoading() {
  return (
    <PageExit>
      <div className="mx-auto max-w-2xl animate-pulse space-y-6" aria-busy="true">
        <div className="h-8 w-40 rounded-md bg-gray-200" />
        <div className="h-4 w-80 max-w-full rounded-md bg-gray-100" />
        <div className="h-40 rounded-2xl border border-gray-200 bg-white" />
        <div className="h-56 rounded-2xl border border-gray-200 bg-white" />
      </div>
    </PageExit>
  )
}
