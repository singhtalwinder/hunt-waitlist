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
 * Fills whatever width it is given; phones get fewer, bigger tiles.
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
      className={cn('relative w-full transition-opacity duration-300', ready ? 'opacity-100' : 'opacity-0')}
      style={{ aspectRatio: layout.ratio }}
    >
      {tiles.map((t) => {
        const c = t.company
        const left = (t.x / UNITS_WIDE) * 100
        const top = (t.y / height) * 100
        const wPct = (t.w / UNITS_WIDE) * 100
        const hPct = (t.h / height) * 100
        const px = { w: (wPct / 100) * width, h: (hPct / 100) * (width / layout.ratio) }
        const logoSize = Math.round(Math.min(56, Math.max(32, Math.min(px.w, px.h) * 0.46)))
        const showName = px.w >= 100 && px.h >= 76

        return (
          <div
            key={c.domain}
            className="absolute p-[3px]"
            style={{ left: `${left}%`, top: `${top}%`, width: `${wPct}%`, height: `${hPct}%` }}
          >
            <div
              role="group"
              aria-label={`${c.name}, ${fmt(c.openRoles)} open ${c.openRoles === 1 ? 'role' : 'roles'}`}
              className="group relative flex h-full w-full flex-col items-center justify-center gap-1 rounded-xl border border-gray-200 bg-white p-1 transition-colors duration-200 hover:border-primary/50 hover:bg-orange-50/50"
            >
              <CompanyLogo
                name={c.name}
                src={c.logo}
                size={logoSize}
                requireCrisp
                fallback={showName ? 'hidden' : 'letter'}
              />
              {showName && (
                <div className="w-full min-w-0 px-1 text-center">
                  <p className="truncate text-sm font-semibold text-gray-900">{c.name}</p>
                  <p className="text-xs text-gray-500">
                    {fmt(c.openRoles)} {c.openRoles === 1 ? 'role' : 'roles'}
                  </p>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
