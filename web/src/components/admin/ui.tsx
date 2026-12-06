import Link from 'next/link'
import { cn } from '@/lib/utils'

const TONES: Record<string, string> = {
  healthy: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  success: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  unchanged: 'bg-slate-50 text-slate-600 ring-slate-200',
  degraded: 'bg-amber-50 text-amber-800 ring-amber-200',
  suspect_empty: 'bg-amber-50 text-amber-800 ring-amber-200',
  sanity_drop: 'bg-amber-50 text-amber-800 ring-amber-200',
  candidate: 'bg-sky-50 text-sky-700 ring-sky-200',
  strong: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  stretch: 'bg-amber-50 text-amber-800 ring-amber-200',
  skip: 'bg-slate-100 text-slate-500 ring-slate-200',
  saved: 'bg-sky-50 text-sky-700 ring-sky-200',
  applied: 'bg-violet-50 text-violet-700 ring-violet-200',
  dismissed: 'bg-slate-100 text-slate-500 ring-slate-200',
  pending_delist: 'bg-amber-50 text-amber-800 ring-amber-200',
  dry_run: 'bg-violet-50 text-violet-700 ring-violet-200',
  broken: 'bg-red-50 text-red-700 ring-red-200',
  error: 'bg-red-50 text-red-700 ring-red-200',
  rejected: 'bg-slate-100 text-slate-500 ring-slate-200',
  paused: 'bg-slate-100 text-slate-600 ring-slate-300',
  closed: 'bg-slate-100 text-slate-500 ring-slate-200',
  published: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  draft: 'bg-amber-50 text-amber-800 ring-amber-200',
}

export function Pill({ value, className }: { value: string | null | undefined; className?: string }) {
  if (!value) return <span className="text-slate-400">-</span>
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap',
        TONES[value] ?? 'bg-slate-50 text-slate-700 ring-slate-200',
        className,
      )}
    >
      {value.replace(/_/g, ' ')}
    </span>
  )
}

export function ago(value: string | null | undefined): string {
  if (!value) return '-'
  const diff = Date.now() - new Date(value).getTime()
  const future = diff < 0
  const s = Math.abs(diff) / 1000
  const label =
    s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`
  return future ? `in ${label}` : `${label} ago`
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {children}
    </div>
  )
}

export function Stat({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: string; href?: string }) {
  const body = (
    <div className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  )
  return href ? <Link href={href}>{body}</Link> : body
}

export function Table({ head, children, empty }: { head: string[]; children: React.ReactNode; empty?: string }) {
  const hasRows = Array.isArray(children) ? children.length > 0 : !!children
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {hasRows ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="px-3 py-10 text-center text-slate-400">
                {empty ?? 'Nothing here.'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn('px-3 py-2 align-top', className)}>{children}</td>
}
