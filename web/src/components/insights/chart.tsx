/* eslint-disable @next/next/no-img-element -- small employer logos from a third party, already sized by the CDN */
import { chartValue, int, usd } from '@/lib/insights/format'
import type { ChartSpec, Finding } from '@/lib/insights/types'
import { cn } from '@/lib/utils'

const ORANGE = 'bg-primary'
const GREY = 'bg-gray-300'

const exact = (unit: 'count' | 'percent' | 'usd', v: number) => (unit === 'count' ? int(v) : unit === 'usd' ? usd(v) : chartValue(unit, v))

function Bars({ chart }: { chart: Extract<ChartSpec, { type: 'bars' | 'map' }> }) {
  const unit = chart.type === 'bars' ? chart.unit : 'count'
  const rows = chart.type === 'bars' ? chart.rows : chart.rows.map((r) => ({ label: r.label, value: r.value, note: undefined, highlight: false }))
  const max = Math.max(...rows.map((r) => r.value)) || 1
  return (
    <ul className="space-y-2.5" aria-label={chart.title}>
      {rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(7rem,12rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate font-medium text-gray-900" title={r.label}>
            {r.label}
          </span>
          <span className="h-5 overflow-hidden rounded bg-gray-100" aria-hidden="true">
            <span className={cn('block h-full rounded', r.highlight || i === 0 ? ORANGE : GREY)} style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%` }} />
          </span>
          <span className="w-16 text-right font-semibold tabular-nums text-gray-900">{exact(unit, r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

function Range({ chart }: { chart: Extract<ChartSpec, { type: 'range' }> }) {
  const max = Math.max(...chart.rows.map((r) => r.p75)) || 1
  const pos = (v: number) => `${(v / max) * 100}%`
  return (
    <ul className="space-y-3" aria-label={chart.title}>
      {chart.rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[minmax(7rem,12rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate font-medium text-gray-900" title={r.label}>
            {r.label}
          </span>
          <span className="relative h-5 rounded bg-gray-100" aria-hidden="true">
            <span className={cn('absolute top-0 h-full rounded', i === 0 ? 'bg-primary/40' : 'bg-gray-300')} style={{ left: pos(r.p25), width: `calc(${pos(r.p75)} - ${pos(r.p25)})` }} />
            <span className={cn('absolute top-[-3px] h-[26px] w-[3px] rounded', i === 0 ? ORANGE : 'bg-gray-700')} style={{ left: pos(r.p50) }} />
          </span>
          <span className="w-24 text-right font-semibold tabular-nums text-gray-900" title={`Lower quartile ${usd(r.p25)}, upper quartile ${usd(r.p75)}, ${int(r.n)} roles`}>
            {usd(r.p50)}
          </span>
        </li>
      ))}
      <li className="pt-1 text-xs text-gray-500">Bar: the middle half of stated pay. Line: the median.</li>
    </ul>
  )
}

function Logos({ chart }: { chart: Extract<ChartSpec, { type: 'logos' }> }) {
  const max = Math.max(...chart.rows.map((r) => r.value)) || 1
  return (
    <ul className="space-y-2.5" aria-label={chart.title}>
      {chart.rows.map((r, i) => (
        <li key={r.label} className="grid grid-cols-[2rem_minmax(6rem,11rem)_1fr_auto] items-center gap-3 text-sm">
          {r.logo ? (
            <img src={r.logo} alt="" width={28} height={28} loading="lazy" className="h-7 w-7 rounded object-contain" />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded bg-gray-100 text-xs font-bold text-gray-600" aria-hidden="true">
              {r.label.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="truncate font-medium text-gray-900" title={r.label}>
            {r.label}
          </span>
          <span className="h-4 overflow-hidden rounded bg-gray-100" aria-hidden="true">
            <span className={cn('block h-full rounded', i === 0 ? ORANGE : GREY)} style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%` }} />
          </span>
          <span className="w-16 text-right font-semibold tabular-nums text-gray-900">{int(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

function Trend({ chart }: { chart: Extract<ChartSpec, { type: 'trend' }> }) {
  const pts = chart.points
  if (pts.length < 2) return null
  const w = 640
  const h = 180
  const pad = 10
  const vals = pts.map((p) => p.value)
  const min = Math.min(...vals)
  const span = Math.max(...vals) - min || 1
  const step = (w - pad * 2) / (pts.length - 1)
  const xy = pts.map((p, i) => [pad + i * step, h - pad - ((p.value - min) / span) * (h - pad * 2)] as const)
  return (
    <figure>
      <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={chart.title} className="w-full">
        <polyline fill="none" stroke="#ff4500" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" points={xy.map((c) => c.join(',')).join(' ')} />
        {xy.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="3.5" fill="#ff4500">
            <title>{`${pts[i].label}: ${exact(chart.unit, pts[i].value)}`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-gray-500">
        <span>
          {pts[0].label}: {exact(chart.unit, pts[0].value)}
        </span>
        <span>
          {pts[pts.length - 1].label}: {exact(chart.unit, pts[pts.length - 1].value)}
        </span>
      </figcaption>
    </figure>
  )
}

/** A finding's chart as real markup: selectable, accessible, and sharp at any width. The PNG card is for X and link previews. */
export function Chart({ chart }: { chart: ChartSpec }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-5">
      <p className="mb-4 text-sm font-medium text-gray-500">{chart.title}</p>
      {chart.type === 'bars' || chart.type === 'map' ? <Bars chart={chart} /> : chart.type === 'range' ? <Range chart={chart} /> : chart.type === 'logos' ? <Logos chart={chart} /> : <Trend chart={chart} />}
    </div>
  )
}

/** The big-number block for a finding with no chart. */
export function StatBlock({ stat }: { stat: Finding['stat'] }) {
  return (
    <div className="rounded-xl border border-orange-100 bg-orange-50 p-6">
      <p className="font-hunt text-5xl font-extrabold tracking-tight text-primary">{stat.value}</p>
      <p className="mt-1 text-base text-gray-700">{stat.label}</p>
      {stat.delta && <p className="mt-1 text-sm font-semibold text-gray-900">{stat.delta}</p>}
    </div>
  )
}

/** The cover card's headline figures as page content. */
export function Tiles({ tiles }: { tiles: { value: string; label: string }[] }) {
  return (
    <dl className="mb-4 grid gap-3 sm:grid-cols-3">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-xl border border-orange-100 bg-orange-50 p-5">
          <dd className="font-hunt text-3xl font-extrabold tracking-tight text-primary">{t.value}</dd>
          <dt className="mt-1 text-sm text-gray-700">{t.label}</dt>
        </div>
      ))}
    </dl>
  )
}
