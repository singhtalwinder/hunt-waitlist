'use client'

import Link from 'next/link'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MapCompany } from '@/lib/live/overview'
import { tileWeight, treemap } from '@/lib/live/treemap'
import { cn } from '@/lib/utils'
import { CompanyLogo } from './company-logo'
import { useCrispLogos } from './crisp-logos'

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

  const { crisp, ready: logosReady } = useCrispLogos(
    companies.map((c) => c.logo),
    56,
  )
  const usable = useMemo(() => companies.filter((c) => crisp.has(c.logo)), [companies, crisp])

  const narrow = width < 720
  const layout = narrow ? LAYOUTS.narrow : LAYOUTS.wide
  const height = UNITS_WIDE / layout.ratio
  const shown = logosReady

  const tiles = useMemo(
    () =>
      treemap(
        usable.slice(0, layout.tiles).map((c) => ({ company: c, value: tileWeight(c.openRoles) })),
        UNITS_WIDE,
        height,
      ),
    [usable, layout.tiles, height],
  )

  if (!companies.length || (logosReady && !usable.length)) return null

  return (
    <div
      ref={ref}
      className={cn('relative w-full transition-opacity duration-300', ready && shown ? 'opacity-100' : 'opacity-0')}
      style={{ aspectRatio: layout.ratio }}
    >
      {tiles.map((t) => {
        const c = t.company
        const left = (t.x / UNITS_WIDE) * 100
        const top = (t.y / height) * 100
        const wPct = (t.w / UNITS_WIDE) * 100
        const hPct = (t.h / height) * 100
        const px = { w: (wPct / 100) * width, h: (hPct / 100) * (width / layout.ratio) }
        // Outer p-[3px] + inner p-1. Name only when the tile can hold a 56px mark plus two lines; otherwise
        // the mark scales with the tile and the label is dropped.
        const innerW = px.w - 14
        const innerH = px.h - 14
        const shorter = Math.min(innerW, innerH)
        const showName = innerW >= 108 && innerH >= 120
        const logoSize = Math.round(
          Math.min(56, Math.max(16, showName ? Math.min(innerW, innerH - 42) : shorter * 0.55)),
        )

        return (
          <div
            key={c.domain}
            className="absolute p-[3px]"
            style={{ left: `${left}%`, top: `${top}%`, width: `${wPct}%`, height: `${hPct}%` }}
          >
            <Link
              href={`/companies/${c.slug}`}
              aria-label={`${c.name}, ${fmt(c.openRoles)} open ${c.openRoles === 1 ? 'role' : 'roles'}`}
              className={cn(
                'group relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white p-1 transition-colors duration-200 hover:border-primary/50 hover:bg-orange-50/50 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                showName && 'gap-1',
              )}
            >
              <CompanyLogo name={c.name} src={c.logo} size={logoSize} fallback="hidden" />
              {showName && (
                <div className="w-full min-w-0 px-1 text-center">
                  <p className="truncate text-sm font-semibold text-gray-900">{c.name}</p>
                  <p className="text-xs text-gray-500">
                    {fmt(c.openRoles)} {c.openRoles === 1 ? 'role' : 'roles'}
                  </p>
                </div>
              )}
            </Link>
          </div>
        )
      })}
    </div>
  )
}
