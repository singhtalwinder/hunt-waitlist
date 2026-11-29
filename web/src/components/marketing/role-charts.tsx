'use client'

import { useRef, useState } from 'react'
import { COUNTRY_PATHS, MAP_HEIGHT, MAP_WIDTH } from '@/lib/geo/world-map'

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const nameOf = (code: string) => {
  try {
    return regionNames.of(code) ?? code
  } catch {
    return code
  }
}

const roles = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'role' : 'roles'}`

interface Tip {
  x: number
  y: number
  title: string
  detail: string
}

/** Tracks a tooltip positioned relative to its chart container. */
function useTip() {
  const ref = useRef<HTMLDivElement>(null)
  const [tip, setTip] = useState<Tip | null>(null)
  const show = (clientX: number, clientY: number, title: string, detail: string) => {
    const rect = ref.current?.getBoundingClientRect()
    if (!rect) return
    // Keep the bubble inside the card horizontally.
    const x = Math.min(Math.max(clientX - rect.left, 70), rect.width - 70)
    setTip({ x, y: clientY - rect.top, title, detail })
  }
  /** Anchor the tooltip to an element (keyboard focus). */
  const showAt = (el: Element, title: string, detail: string) => {
    const rect = ref.current?.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    if (!rect) return
    show(box.left + box.width / 2, box.top, title, detail)
  }
  return { ref, tip, show, showAt, hide: () => setTip(null) }
}

function TipBubble({ tip }: { tip: Tip | null }) {
  if (!tip) return null
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[130%] whitespace-nowrap rounded-lg bg-gray-900 px-3 py-2 text-xs text-white shadow-lg"
      style={{ left: tip.x, top: tip.y }}
    >
      <p className="font-semibold">{tip.title}</p>
      <p className="text-gray-300">{tip.detail}</p>
    </div>
  )
}

// Light to deep orange, by square-rooted share so small countries stay visible.
const shade = (t: number) => {
  const from = [254, 215, 170]
  const to = [234, 88, 12]
  return `rgb(${from.map((f, i) => Math.round(f + (to[i] - f) * t)).join(',')})`
}

/** Choropleth world map. Hover a country (or a legend entry) to highlight it and see its numbers. */
export function WorldMap({
  percents,
  counts,
  top,
}: {
  percents: Record<string, number>
  counts: Record<string, number>
  top: { code: string; label: string; percent: number }[]
}) {
  const { ref, tip, show, hide } = useTip()
  const [active, setActive] = useState<string | null>(null)
  const max = Math.max(1, ...Object.values(percents))
  const summary = top.map((t) => `${t.label} ${t.percent}%`).join(', ')

  const describe = (code: string) => {
    const n = counts[code] ?? 0
    const pct = percents[code] ?? 0
    return { title: nameOf(code), detail: n ? `${roles(n)} \u00b7 ${pct < 1 ? '<1' : Math.round(pct)}%` : 'No open roles' }
  }

  return (
    <div ref={ref} className="relative flex flex-1 flex-col justify-between gap-5" onPointerLeave={() => { hide(); setActive(null) }}>
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} role="img" aria-label={`World map of where roles are located: ${summary}`} className="h-auto w-full">
        {Object.entries(COUNTRY_PATHS).map(([code, d]) => {
          const pct = percents[code]
          const on = active === code
          return (
            <path
              key={code}
              d={d}
              fill={pct ? shade(Math.sqrt(pct / max)) : '#eceff3'}
              stroke={on ? '#111827' : '#fff'}
              strokeWidth={on ? 1.6 : 0.6}
              strokeLinejoin="round"
              className="cursor-pointer transition-[stroke-width] duration-100"
              style={on ? { filter: 'brightness(0.92)' } : undefined}
              onPointerEnter={(e) => {
                setActive(code)
                const t = describe(code)
                show(e.clientX, e.clientY, t.title, t.detail)
              }}
              onPointerMove={(e) => {
                const t = describe(code)
                show(e.clientX, e.clientY, t.title, t.detail)
              }}
            />
          )
        })}
        {/* Draw the active country last so its outline is not covered by neighbours. */}
        {active && COUNTRY_PATHS[active] && (
          <path d={COUNTRY_PATHS[active]} fill="none" stroke="#111827" strokeWidth={1.6} strokeLinejoin="round" pointerEvents="none" />
        )}
      </svg>
      <ul className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-gray-700">
        {top.map((t) => (
          <li key={t.code}>
            <button
              type="button"
              onPointerEnter={() => setActive(t.code)}
              onPointerLeave={() => setActive(null)}
              onFocus={() => setActive(t.code)}
              onBlur={() => setActive(null)}
              className={`flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors ${active === t.code ? 'bg-gray-100' : ''}`}
            >
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: shade(Math.sqrt((percents[t.code] ?? 0) / max)) }} />
              {t.label} <span className="text-gray-400">{t.percent}%</span>
            </button>
          </li>
        ))}
      </ul>
      <TipBubble tip={tip} />
    </div>
  )
}

/** Vertical bar chart. Hovering or focusing a bar highlights it, dims the rest and shows its numbers. */
export function ColumnChart({ items }: { items: { label: string; short?: string; percent: number; count: number }[] }) {
  const { ref, tip, show, showAt, hide } = useTip()
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...items.map((i) => i.percent))
  const leave = () => {
    hide()
    setActive(null)
  }
  return (
    <div ref={ref} className="relative flex flex-1 items-stretch gap-2 sm:gap-3" role="group" aria-label={items.map((i) => `${i.label} ${i.percent}%`).join(', ')} onPointerLeave={leave}>
      {items.map((i, idx) => (
        <div
          key={i.label}
          tabIndex={0}
          aria-label={`${i.label}: ${i.percent}%, ${roles(i.count)}`}
          onPointerEnter={(e) => {
            setActive(idx)
            show(e.clientX, e.clientY, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)
          }}
          onPointerMove={(e) => show(e.clientX, e.clientY, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)}
          onFocus={(e) => {
            setActive(idx)
            showAt(e.currentTarget, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)
          }}
          onBlur={leave}
          className="flex min-w-0 flex-1 cursor-pointer flex-col items-center justify-end gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        >
          <span className={`text-xs font-semibold tabular-nums transition-colors ${active === idx ? 'text-black' : 'text-gray-700'}`}>{i.percent}%</span>
          <div className="flex min-h-40 w-full flex-1 items-end">
            <div
              className={`w-full rounded-t-lg transition-all duration-150 ${active === idx ? 'bg-orange-600' : active === null ? 'bg-primary' : 'bg-primary/40'}`}
              style={{ height: `${Math.max(3, Math.round((i.percent / max) * 100))}%` }}
            />
          </div>
          <span className={`w-full truncate text-center text-[11px] transition-colors sm:text-xs ${active === idx ? 'font-semibold text-black' : 'text-gray-500'}`}>{i.short ?? i.label}</span>
        </div>
      ))}
      <TipBubble tip={tip} />
    </div>
  )
}

/** Horizontal bar chart. Hovering or focusing a row highlights it and shows its numbers. */
export function BarList({ items }: { items: { label: string; percent: number; count: number }[] }) {
  const { ref, tip, show, showAt, hide } = useTip()
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...items.map((i) => i.percent))
  const leave = () => {
    hide()
    setActive(null)
  }
  return (
    <div ref={ref} className="relative flex flex-1 flex-col" onPointerLeave={leave}>
    <ul className="flex flex-1 flex-col justify-between gap-1">
      {items.map((i, idx) => (
        <li
          key={i.label}
          tabIndex={0}
          aria-label={`${i.label}: ${i.percent}%, ${roles(i.count)}`}
          onPointerEnter={(e) => {
            setActive(idx)
            show(e.clientX, e.clientY, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)
          }}
          onPointerMove={(e) => show(e.clientX, e.clientY, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)}
          onFocus={(e) => {
            setActive(idx)
            showAt(e.currentTarget, i.label, `${i.percent}% \u00b7 ${roles(i.count)}`)
          }}
          onBlur={leave}
          className={`grid cursor-pointer grid-cols-[minmax(0,9.5rem)_1fr_2.25rem] items-center gap-3 rounded-md px-2 py-1.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/50 ${active === idx ? 'bg-orange-50' : ''}`}
        >
          <span className={`truncate ${active === idx ? 'font-semibold text-black' : 'text-gray-700'}`}>{i.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-gray-100">
            <span
              className={`block h-full rounded-full transition-colors duration-150 ${active === idx ? 'bg-orange-600' : active === null ? 'bg-primary' : 'bg-primary/40'}`}
              style={{ width: `${Math.max(4, Math.round((i.percent / max) * 100))}%` }}
            />
          </span>
          <span className="text-right tabular-nums text-gray-500">{i.percent}%</span>
        </li>
      ))}
    </ul>
      <TipBubble tip={tip} />
    </div>
  )
}
