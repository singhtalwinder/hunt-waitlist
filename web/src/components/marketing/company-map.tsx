'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MapCompany } from '@/lib/live/overview'
import { tileWeight, treemap } from '@/lib/live/treemap'
import { cn } from '@/lib/utils'
import { CompanyLogo } from './company-logo'

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Layout box in arbitrary units; tiles are positioned in % of it, so the map scales to any width. */
const UNITS_WIDE = 1000
const LAYOUTS = {
  wide: { ratio: 2.6, tiles: 30 },
  narrow: { ratio: 0.85, tiles: 14 },
} as const

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * "Stock market map" of companies: every tile's area follows its number of open roles (compressed and capped in
 * `tileWeight`, so one huge employer cannot take over and a company with a single role is still a visible tile).
 * Hover or focus a tile to see the openings. Fills whatever width it is given; phones get fewer, bigger tiles.
 */
export function CompanyMap({ companies }: { companies: MapCompany[] }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(UNITS_WIDE)
  const [ready, setReady] = useState(false)

  useIsoLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(el.getBoundingClientRect().width || UNITS_WIDE)
    measure()
    setReady(true)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const narrow = width < 720
  const layout = narrow ? LAYOUTS.narrow : LAYOUTS.wide
  const height = UNITS_WIDE / layout.ratio

  const tiles = useMemo(
    () =>
      treemap(
        companies.slice(0, layout.tiles).map((c) => ({ company: c, value: tileWeight(c.openRoles) })),
        UNITS_WIDE,
        height,
      ),
    [companies, layout.tiles, height],
  )

  if (!companies.length) return null

  return (
    <div
      ref={ref}
      className={cn('relative w-full overflow-x-clip transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')}
      style={{ aspectRatio: layout.ratio }}
    >
      {tiles.map((t) => {
        const c = t.company
        const left = (t.x / UNITS_WIDE) * 100
        const top = (t.y / height) * 100
        const wPct = (t.w / UNITS_WIDE) * 100
        const hPct = (t.h / height) * 100
        const px = { w: (wPct / 100) * width, h: (hPct / 100) * (width / layout.ratio) }
        const logoSize = Math.round(Math.min(56, Math.max(20, Math.min(px.w, px.h) * 0.46)))
        const showName = px.w >= 118 && px.h >= 92
        const centerX = left + wPct / 2
        const below = top + hPct / 2 < 50

        return (
          <div
            key={c.domain}
            className="absolute p-[3px] hover:z-30 focus-within:z-30"
            style={{ left: `${left}%`, top: `${top}%`, width: `${wPct}%`, height: `${hPct}%` }}
          >
            <div
              tabIndex={0}
              role="group"
              aria-label={`${c.name}, ${fmt(c.openRoles)} open ${c.openRoles === 1 ? 'role' : 'roles'}`}
              className="group relative flex h-full w-full flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white p-1 outline-none transition-all duration-200 hover:border-primary/60 hover:bg-orange-50/50 hover:shadow-lg hover:shadow-orange-100 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <CompanyLogo name={c.name} src={c.logo} size={logoSize} />
              {showName && (
                <div className="w-full min-w-0 px-1 text-center">
                  <p className="truncate text-sm font-semibold text-gray-900">{c.name}</p>
                  <p className="text-xs text-gray-500">
                    {fmt(c.openRoles)} {c.openRoles === 1 ? 'role' : 'roles'}
                  </p>
                </div>
              )}

              <div
                aria-hidden="true"
                className={cn(
                  'pointer-events-none absolute z-40 w-60 max-w-[80vw] rounded-xl bg-gray-900 p-3.5 text-left text-white opacity-0 shadow-xl transition-opacity duration-150 group-hover:opacity-100 group-focus:opacity-100',
                  below ? 'top-full mt-2' : 'bottom-full mb-2',
                  narrow
                    ? centerX < 45
                      ? 'left-0'
                      : 'right-0'
                    : centerX < 25
                      ? 'left-0'
                      : centerX > 75
                        ? 'right-0'
                        : 'left-1/2 -translate-x-1/2',
                )}
              >
                <p className="truncate text-sm font-semibold">{c.name}</p>
                <p className="mt-0.5 text-xs font-medium text-orange-300">
                  {fmt(c.openRoles)} open {c.openRoles === 1 ? 'role' : 'roles'}
                </p>
                {c.titles.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs text-gray-200">
                    {c.titles.map((title) => (
                      <li key={title} className="truncate">
                        {title}
                      </li>
                    ))}
                    {c.openRoles > c.titles.length && <li className="text-gray-400">+{fmt(c.openRoles - c.titles.length)} more</li>}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
