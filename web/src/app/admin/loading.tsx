import { PageExit } from '@/components/motion/page-transition'

export default function AdminLoading() {
  return (
    <PageExit>
      <div className="animate-pulse space-y-4">
        <div className="h-8 w-48 rounded-md bg-slate-200" />
        <div className="h-4 w-80 rounded-md bg-slate-100" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-100" />
          ))}
        </div>
        <div className="h-64 rounded-xl bg-slate-100" />
      </div>
    </PageExit>
  )
}
