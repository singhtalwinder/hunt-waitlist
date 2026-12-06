import Link from 'next/link'
import type { BucketSummary, EntitySummary } from '@/lib/admin/pipeline'
import { cn } from '@/lib/utils'

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '0%')

const TONE = {
  live: { dot: 'bg-emerald-500', text: 'text-emerald-700', bar: 'bg-emerald-500', title: 'Live' },
  pending: { dot: 'bg-sky-500', text: 'text-sky-700', bar: 'bg-sky-400', title: 'Pending' },
  stuck: { dot: 'bg-amber-500', text: 'text-amber-700', bar: 'bg-amber-500', title: 'Stuck' },
  out: { dot: 'bg-slate-300', text: 'text-slate-500', bar: 'bg-slate-300', title: '' },
} as const

type Tone = keyof typeof TONE

const COPY = {
  companies: {
    title: 'Companies',
    live: 'Scraping works',
    pending: 'Will move on their own',
    stuck: 'Need you',
    out: 'Rejected',
  },
  jobs: {
    title: 'Jobs',
    live: 'Shown to candidates',
    pending: 'On their way',
    stuck: 'Failed, will not retry',
    out: 'Outside our markets',
  },
} as const

function Tile({ tone, label, hint, value, share, href }: { tone: Tone; label: string; hint: string; value: number; share?: string; href: string }) {
  return (
    <Link href={href} className="block rounded-lg border border-slate-200 bg-white p-3 transition-colors hover:border-slate-400">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-500">
        <span className={cn('size-2 rounded-full', TONE[tone].dot)} />
        {label}
      </div>
      <div className={cn('mt-1 text-2xl font-semibold tabular-nums', tone === 'stuck' && value > 0 ? 'text-amber-700' : 'text-slate-900')}>{value.toLocaleString()}</div>
      <div className="mt-0.5 text-xs text-slate-500">
        {share && <span className="mr-1 font-medium text-slate-600">{share}</span>}
        {hint}
      </div>
    </Link>
  )
}

function Reasons({ tone, title, summary }: { tone: Tone; title: string; summary: BucketSummary }) {
  if (!summary.reasons.length) return null
  return (
    <div>
      <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5">
        <h3 className={cn('text-xs font-semibold uppercase tracking-wide', TONE[tone].text)}>{title}</h3>
        <Link href={summary.href} className="text-xs tabular-nums text-slate-500 hover:text-slate-900">
          {summary.total.toLocaleString()} · see all →
        </Link>
      </div>
      <ul className="divide-y divide-slate-100">
        {summary.reasons.map((r) => {
          const body = (
            <div className="flex items-start justify-between gap-4 py-2">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900">{r.label}</div>
                {r.hint && <div className="text-xs text-slate-500">{r.hint}</div>}
              </div>
              <div className="shrink-0 text-right">
                <div className="text-sm font-semibold tabular-nums text-slate-900">{r.n.toLocaleString()}</div>
                <div className="text-xs tabular-nums text-slate-400">{pct(r.n, summary.total)}</div>
              </div>
            </div>
          )
          return (
            <li key={r.reason}>
              <Link href={r.href} className="-mx-2 block rounded-md px-2 hover:bg-slate-50">
                {body}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function PipelineCard({ summary }: { summary: EntitySummary }) {
  const copy = COPY[summary.entity]
  const { live, pending, stuck, out } = summary
  return (
    <section className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-semibold text-slate-900">{copy.title}</h2>
        <span className="text-xs text-slate-500">{summary.total.toLocaleString()} in the funnel</span>
      </div>

      <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-slate-200">
        {(['live', 'pending', 'stuck'] as const).map((k) => {
          const n = summary[k].total
          return n ? <div key={k} className={TONE[k].bar} style={{ width: `${(n / summary.total) * 100}%` }} title={`${TONE[k].title}: ${n.toLocaleString()}`} /> : null
        })}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Tile tone="live" label="Live" hint={copy.live} value={live.total} share={pct(live.total, summary.total)} href={live.href} />
        <Tile tone="pending" label="Pending" hint={copy.pending} value={pending.total} share={pct(pending.total, summary.total)} href={pending.href} />
        <Tile tone="stuck" label="Stuck" hint={copy.stuck} value={stuck.total} share={pct(stuck.total, summary.total)} href={stuck.href} />
        <Tile tone="out" label={copy.out} hint="Not in the funnel" value={out.total} href={out.href} />
      </div>

      <div className="mt-6 space-y-6">
        <Reasons tone="stuck" title="Why they are stuck" summary={stuck} />
        <Reasons tone="pending" title="What is pending" summary={pending} />
        <Reasons tone="live" title="What is live" summary={live} />
        <Reasons tone="out" title={copy.out} summary={out} />
      </div>
    </section>
  )
}
