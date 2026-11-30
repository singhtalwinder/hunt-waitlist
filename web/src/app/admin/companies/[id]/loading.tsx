import { PageExit } from '@/components/motion/page-transition'

export default function CompanyLoading() {
  return (
    <PageExit>
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-64 rounded-md bg-slate-200" />
        <div className="grid gap-4 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-48 rounded-xl bg-slate-100" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-100" />
      </div>
    </PageExit>
  )
}
