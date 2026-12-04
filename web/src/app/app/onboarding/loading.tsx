import { PageExit } from '@/components/motion/page-transition'

/** Fallback for onboarding only. A loading file next to the /app layout would also cover matches and flash before the matches skeleton. */
export default function OnboardingLoading() {
  return (
    <PageExit>
      <div className="mx-auto max-w-2xl animate-pulse space-y-6 px-4 py-7 sm:px-5" aria-busy="true">
        <div className="h-8 w-56 rounded-md bg-gray-200" />
        <div className="h-4 w-80 max-w-full rounded-md bg-gray-100" />
        <div className="h-64 rounded-2xl border border-gray-200 bg-white" />
      </div>
    </PageExit>
  )
}
