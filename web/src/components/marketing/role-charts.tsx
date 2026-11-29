import { COUNTRY_PATHS, MAP_HEIGHT, MAP_WIDTH } from '@/lib/geo/world-map'

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const nameOf = (code: string) => {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

/** Card shell shared by the 2x2 stat grid so all four blocks line up and match in size. */
export function StatCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="flex h-full flex-col rounded-2xl border border-gray-200 bg-white p-6">
      <h3 className="font-hunt text-lg font-bold text-black">{title}</h3>
      {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
      <div className="mt-5 flex flex-1 flex-col">{children}</div>
    </section>
  )
}

// Light to deep orange, by square-rooted share so small countries stay visible.
const shade = (t: number) => {
  const from = [254, 215, 170]
  const to = [234, 88, 12]
  return `rgb(${from.map((f, i) => Math.round(f + (to[i] - f) * t)).join(',')})`
}

/** Choropleth world map: countries are shaded by their share of open roles. */
export function WorldMap({ percents, top }: { percents: Record<string, number>; top: { code: string; label: string; percent: number }[] }) {
  const max = Math.max(1, ...Object.values(percents))
  const summary = top.map((t) => `${t.label} ${t.percent}%`).join(', ')
  return (
    <div className="flex flex-1 flex-col justify-between gap-5">
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} role="img" aria-label={`World map of where roles are located: ${summary}`} className="h-auto w-full">
        {Object.entries(COUNTRY_PATHS).map(([code, d]) => {
          const pct = percents[code]
          return (
            <path key={code} d={d} fill={pct ? shade(Math.sqrt(pct / max)) : '#eceff3'} stroke="#fff" strokeWidth={0.6} strokeLinejoin="round">
              {pct ? <title>{`${nameOf(code)}: ${pct < 1 ? '<1' : Math.round(pct)}%`}</title> : null}
            </path>
          )
        })}
      </svg>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-gray-700">
        {top.map((t) => (
          <li key={t.code} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: shade(Math.sqrt((percents[t.code] ?? 0) / max)) }} />
            {t.label} <span className="text-gray-400">{t.percent}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Vertical bar chart. */
export function ColumnChart({ items }: { items: { label: string; short?: string; percent: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.percent))
  return (
    <div className="flex flex-1 items-stretch gap-2 sm:gap-3" role="img" aria-label={items.map((i) => `${i.label} ${i.percent}%`).join(', ')}>
      {items.map((i) => (
        <div key={i.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
          <span className="text-xs font-semibold tabular-nums text-gray-700">{i.percent}%</span>
          <div className="flex min-h-40 w-full flex-1 items-end">
            <div className="w-full rounded-t-lg bg-primary" style={{ height: `${Math.max(3, Math.round((i.percent / max) * 100))}%` }} />
          </div>
          <span className="w-full truncate text-center text-[11px] text-gray-500 sm:text-xs" title={i.label}>
            {i.short ?? i.label}
          </span>
        </div>
      ))}
    </div>
  )
}

/** Horizontal bar chart with the label on the left and the value on the right. */
export function BarList({ items }: { items: { label: string; percent: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.percent))
  return (
    <ul className="flex flex-1 flex-col justify-between gap-2.5">
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[minmax(0,9.5rem)_1fr_2.25rem] items-center gap-3 text-sm">
          <span className="truncate text-gray-700" title={i.label}>
            {i.label}
          </span>
          <span className="h-2.5 overflow-hidden rounded-full bg-gray-100">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, Math.round((i.percent / max) * 100))}%` }} />
          </span>
          <span className="text-right tabular-nums text-gray-500">{i.percent}%</span>
        </li>
      ))}
    </ul>
  )
}
