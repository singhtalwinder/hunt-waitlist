import { PageExit } from '@/components/motion/page-transition'

export default function JobsLoading() {
  return (
    <PageExit>
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-32 rounded-md bg-slate-200" />
        <div className="h-4 w-96 rounded-md bg-slate-100" />
        <div className="h-96 rounded-xl bg-slate-100" />
      </div>
    </PageExit>
  )
}
