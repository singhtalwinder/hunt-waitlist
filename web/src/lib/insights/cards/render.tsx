/* eslint-disable @next/next/no-img-element -- these elements are rendered to PNG by satori, not shipped to a browser */
import { ImageResponse } from 'next/og'
import type { ReactElement } from 'react'
import { COUNTRY_PATHS, MAP_HEIGHT, MAP_WIDTH } from '@/lib/geo/world-map'
import { chartValue, compact, int, usdShort } from '../format'
import type { CardFrame, CardSpec, ChartSpec } from '../types'
import { loadFonts } from './fonts'
import { COLORS, SIZES, unit, type CardVariant } from './theme'

type Logos = Map<string, string>
type Chart<T extends ChartSpec['type']> = Extract<ChartSpec, { type: T }>

const flex = { display: 'flex' } as const

const valueText = chartValue

function titleSize(text: string, u: (n: number) => number, big: boolean): number {
  const n = text.length
  if (big) return u(n > 150 ? 46 : n > 100 ? 54 : 62)
  return u(n > 170 ? 34 : n > 120 ? 38 : 42)
}

function Bars({ chart, u, maxRows }: { chart: Chart<'bars'>; u: (n: number) => number; maxRows: number }) {
  const rows = chart.rows.slice(0, maxRows)
  const max = Math.max(...rows.map((r) => r.value)) || 1
  return (
    <div style={{ ...flex, flexDirection: 'column', flex: 1, justifyContent: 'center', gap: u(14) }}>
      {rows.map((r) => (
        <div key={r.label} style={{ ...flex, alignItems: 'center', height: u(48) }}>
          <div
            style={{ ...flex, width: u(400), fontSize: u(28), fontWeight: 700, color: COLORS.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingRight: u(20) }}
          >
            {r.label}
          </div>
          <div style={{ ...flex, flex: 1, height: u(40), background: COLORS.track, borderRadius: u(8) }}>
            <div style={{ ...flex, width: `${Math.max(3, (r.value / max) * 100)}%`, height: '100%', background: r.highlight ? COLORS.brand : COLORS.bar, borderRadius: u(8) }} />
          </div>
          <div style={{ ...flex, width: u(190), justifyContent: 'flex-end', alignItems: 'baseline', fontSize: u(30), fontWeight: 800, color: COLORS.ink }}>
            {valueText(chart.unit, r.value)}
          </div>
        </div>
      ))}
    </div>
  )
}

function Range({ chart, u, maxRows }: { chart: Chart<'range'>; u: (n: number) => number; maxRows: number }) {
  const rows = chart.rows.slice(0, maxRows)
  const lo = Math.min(...rows.map((r) => r.p25)) * 0.9
  const hi = Math.max(...rows.map((r) => r.p75)) * 1.05
  const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`
  return (
    <div style={{ ...flex, flexDirection: 'column', flex: 1, justifyContent: 'center', gap: u(14) }}>
      {rows.map((r) => (
        <div key={r.label} style={{ ...flex, alignItems: 'center', height: u(48) }}>
          <div style={{ ...flex, width: u(400), fontSize: u(28), fontWeight: 700, color: COLORS.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', paddingRight: u(20) }}>
            {r.label}
          </div>
          <div style={{ ...flex, flex: 1, height: u(40), background: COLORS.track, borderRadius: u(8), position: 'relative' }}>
            <div style={{ ...flex, position: 'absolute', left: pos(r.p25), width: `${((r.p75 - r.p25) / (hi - lo)) * 100}%`, top: 0, height: '100%', background: COLORS.brandSoft, borderRadius: u(8) }} />
            <div style={{ ...flex, position: 'absolute', left: pos(r.p50), top: u(-4), width: u(8), height: u(48), background: COLORS.brand, borderRadius: u(4) }} />
          </div>
          <div style={{ ...flex, width: u(190), justifyContent: 'flex-end', fontSize: u(30), fontWeight: 800, color: COLORS.ink }}>{usdShort(r.p50)}</div>
        </div>
      ))}
    </div>
  )
}

function Initial({ label, size, u }: { label: string; size: number; u: (n: number) => number }) {
  return (
    <div style={{ ...flex, width: size, height: size, alignItems: 'center', justifyContent: 'center', background: COLORS.brandSoft, color: COLORS.brand, borderRadius: u(16), fontSize: size * 0.5, fontWeight: 800 }}>
      {label.trim().slice(0, 1).toUpperCase()}
    </div>
  )
}

function Logos({ chart, u, logos, maxRows }: { chart: Chart<'logos'>; u: (n: number) => number; logos: Logos; maxRows: number }) {
  const rows = chart.rows.slice(0, Math.min(maxRows + 4, 12))
  const size = u(84)
  return (
    <div style={{ ...flex, flexWrap: 'wrap', flex: 1, alignContent: 'center', gap: u(18) }}>
      {rows.map((r) => {
        const src = r.domain ? logos.get(r.domain) : undefined
        return (
          <div key={r.label} style={{ ...flex, width: '23.8%', alignItems: 'center', gap: u(16), background: COLORS.cream, borderRadius: u(20), padding: `${u(14)}px ${u(16)}px` }}>
            {src ? <img src={src} width={size} height={size} style={{ borderRadius: u(16), objectFit: 'contain', background: '#fff' }} alt="" /> : <Initial label={r.label} size={size} u={u} />}
            <div style={{ ...flex, flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
              <div style={{ ...flex, fontSize: u(24), fontWeight: 700, color: COLORS.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.label}</div>
              <div style={{ ...flex, fontSize: u(32), fontWeight: 800, color: COLORS.brand }}>{int(r.value)}</div>
              {r.note ? <div style={{ ...flex, fontSize: u(18), color: COLORS.muted, fontWeight: 500 }}>{r.note}</div> : null}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function WorldMap({ chart, u }: { chart: Chart<'map'>; u: (n: number) => number }) {
  const byCode = new Map(chart.rows.map((r) => [r.code, r.value]))
  const max = Math.max(...chart.rows.map((r) => r.value), 1)
  // Log scale: one country usually dwarfs the rest, which would turn every other country the same pale shade.
  const shade = (v: number) => {
    const t = Math.log(1 + v) / Math.log(1 + max)
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t)
    return `rgb(${mix(255, 255)}, ${mix(217, 69)}, ${mix(201, 0)})`
  }
  const w = u(980)
  const h = (w * MAP_HEIGHT) / MAP_WIDTH
  const top = [...chart.rows].sort((a, b) => b.value - a.value).slice(0, 6)
  return (
    <div style={{ ...flex, flex: 1, alignItems: 'center', gap: u(32) }}>
      <svg width={w} height={h} viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}>
        {Object.entries(COUNTRY_PATHS).map(([code, d]) => (
          <path key={code} d={d} fill={byCode.has(code) ? shade(byCode.get(code)!) : COLORS.line} stroke="#fff" strokeWidth={0.5} />
        ))}
      </svg>
      <div style={{ ...flex, flexDirection: 'column', flex: 1, gap: u(12) }}>
        {top.map((r, i) => (
          <div key={r.code} style={{ ...flex, justifyContent: 'space-between', alignItems: 'baseline', fontSize: u(28), color: COLORS.ink }}>
            <div style={{ ...flex, fontWeight: 700, color: i === 0 ? COLORS.brand : COLORS.ink }}>{r.label}</div>
            <div style={{ ...flex, fontWeight: 800 }}>{compact(r.value)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function Trend({ chart, u }: { chart: Chart<'trend'>; u: (n: number) => number }) {
  const pts = chart.points
  const w = u(1440)
  const h = u(330)
  const max = Math.max(...pts.map((p) => p.value))
  const min = Math.min(...pts.map((p) => p.value))
  const span = max - min || 1
  const x = (i: number) => (i / Math.max(pts.length - 1, 1)) * w
  const y = (v: number) => h - ((v - min) / span) * (h * 0.8) - h * 0.1
  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ')
  const area = `${line} L${w},${h} L0,${h} Z`
  const last = pts[pts.length - 1]
  return (
    <div style={{ ...flex, flexDirection: 'column', flex: 1, justifyContent: 'center' }}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
        <path d={area} fill={COLORS.brandSoft} opacity={0.6} />
        <path d={line} fill="none" stroke={COLORS.brand} strokeWidth={u(6)} strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(pts.length - 1)} cy={y(last.value)} r={u(10)} fill={COLORS.brand} />
      </svg>
      <div style={{ ...flex, justifyContent: 'space-between', fontSize: u(24), fontWeight: 500, color: COLORS.muted, marginTop: u(10) }}>
        <div style={flex}>{pts[0].label}</div>
        <div style={{ ...flex, color: COLORS.ink, fontWeight: 800 }}>{valueText(chart.unit, last.value)}</div>
        <div style={flex}>{last.label}</div>
      </div>
    </div>
  )
}

function ChartBody({ chart, u, logos, variant }: { chart: ChartSpec; u: (n: number) => number; logos: Logos; variant: CardVariant }) {
  const maxRows = variant === 'og' ? 6 : 8
  switch (chart.type) {
    case 'bars':
      return <Bars chart={chart} u={u} maxRows={maxRows} />
    case 'range':
      return <Range chart={chart} u={u} maxRows={maxRows} />
    case 'logos':
      return <Logos chart={chart} u={u} logos={logos} maxRows={maxRows} />
    case 'map':
      return <WorldMap chart={chart} u={u} />
    case 'trend':
      return <Trend chart={chart} u={u} />
  }
}

function Header({ frame, u }: { frame: CardFrame; u: (n: number) => number }) {
  return (
    <div style={{ ...flex, alignItems: 'center', justifyContent: 'space-between' }}>
      <div style={{ ...flex, fontSize: u(52), fontWeight: 800, color: COLORS.ink, letterSpacing: u(-1) }}>
        hunt<span style={{ color: COLORS.brand }}>.</span>
      </div>
      <div style={{ ...flex, alignItems: 'center', gap: u(14), fontSize: u(24), fontWeight: 700 }}>
        <div style={{ ...flex, background: COLORS.brand, color: '#fff', padding: `${u(8)}px ${u(22)}px`, borderRadius: 999 }}>{frame.kicker}</div>
        <div style={{ ...flex, color: COLORS.body }}>{frame.periodLabel}</div>
      </div>
    </div>
  )
}

function Footer({ frame, u }: { frame: CardFrame; u: (n: number) => number }) {
  return (
    <div style={{ ...flex, alignItems: 'center', justifyContent: 'space-between', borderTop: `${u(2)}px solid ${COLORS.line}`, paddingTop: u(18), fontSize: u(22), fontWeight: 500, color: COLORS.muted }}>
      <div style={flex}>{frame.footer}</div>
      <div style={{ ...flex, fontWeight: 800, color: COLORS.ink }}>hunt.careers</div>
    </div>
  )
}

function Delta({ text, u }: { text: string; u: (n: number) => number }) {
  return (
    <div style={{ ...flex, alignItems: 'center', background: COLORS.brandSoft, color: COLORS.brand, fontSize: u(34), fontWeight: 800, padding: `${u(8)}px ${u(24)}px`, borderRadius: 999 }}>{text}</div>
  )
}

/** The JSX for a card. Every child of a multi-child element sets `display: flex`, which satori requires. */
export function cardElement(card: CardSpec, frame: CardFrame, variant: CardVariant, logos: Logos = new Map()): ReactElement {
  const u = unit(variant)
  const pad = `${u(56)}px ${u(80)}px ${u(44)}px`
  const shell = { ...flex, flexDirection: 'column', width: '100%', height: '100%', background: COLORS.bg, padding: pad, justifyContent: 'space-between', fontFamily: 'Jakarta' } as const
  const accent = <div style={{ ...flex, position: 'absolute', left: 0, top: 0, bottom: 0, width: u(14), background: COLORS.brand }} />

  if (card.template === 'cover') {
    return (
      <div style={{ ...shell, position: 'relative' }}>
        {accent}
        <Header frame={frame} u={u} />
        <div style={{ ...flex, flexDirection: 'column', gap: u(18) }}>
          <div style={{ ...flex, fontSize: u(112), fontWeight: 800, color: COLORS.ink, lineHeight: 1.02, letterSpacing: u(-3) }}>{card.title}</div>
          <div style={{ ...flex, fontSize: u(40), fontWeight: 500, color: COLORS.body }}>{frame.periodLabel}</div>
        </div>
        <div style={{ ...flex, gap: u(24) }}>
          {(card.tiles ?? []).slice(0, 3).map((t) => (
            <div key={t.label} style={{ ...flex, flexDirection: 'column', flex: 1, background: COLORS.cream, borderRadius: u(24), padding: `${u(26)}px ${u(30)}px`, gap: u(6) }}>
              <div style={{ ...flex, fontSize: u(78), fontWeight: 800, color: COLORS.brand, lineHeight: 1 }}>{t.value}</div>
              <div style={{ ...flex, fontSize: u(26), fontWeight: 600, color: COLORS.body }}>{t.label}</div>
            </div>
          ))}
        </div>
        <Footer frame={frame} u={u} />
      </div>
    )
  }

  if (card.template === 'stat' && card.stat) {
    const v = card.stat.value
    return (
      <div style={{ ...shell, position: 'relative' }}>
        {accent}
        <Header frame={frame} u={u} />
        <div style={{ ...flex, flexDirection: 'column', gap: u(10) }}>
          <div style={{ ...flex, fontSize: u(v.length > 7 ? 200 : 260), fontWeight: 800, color: COLORS.brand, lineHeight: 1, letterSpacing: u(-6) }}>{v}</div>
          <div style={{ ...flex, alignItems: 'center', gap: u(24) }}>
            <div style={{ ...flex, fontSize: u(44), fontWeight: 700, color: COLORS.ink }}>{card.stat.label}</div>
            {card.stat.delta ? <Delta text={card.stat.delta} u={u} /> : null}
          </div>
        </div>
        <div style={{ ...flex, fontSize: titleSize(card.title, u, false), fontWeight: 500, color: COLORS.body, lineHeight: 1.25 }}>{card.title}</div>
        <Footer frame={frame} u={u} />
      </div>
    )
  }

  return (
    <div style={{ ...shell, position: 'relative', gap: u(18) }}>
      {accent}
      <Header frame={frame} u={u} />
      <div style={{ ...flex, fontSize: titleSize(card.title, u, false), fontWeight: 800, color: COLORS.ink, lineHeight: 1.18, letterSpacing: u(-0.5) }}>{card.title}</div>
      {card.chart ? (
        <div style={{ ...flex, flexDirection: 'column', flex: 1, gap: u(8) }}>
          <div style={{ ...flex, fontSize: u(24), fontWeight: 700, color: COLORS.muted }}>{card.chart.title}</div>
          <ChartBody chart={card.chart} u={u} logos={logos} variant={variant} />
        </div>
      ) : (
        <div style={{ ...flex, flex: 1 }} />
      )}
      <Footer frame={frame} u={u} />
    </div>
  )
}

const IMAGE_TYPES = /^image\/(png|jpe?g|gif|svg\+xml)/

/** Fetches employer logos into data URIs. A logo that is slow, missing or an unsupported format falls back to a letter tile. */
export async function loadLogos(card: CardSpec): Promise<Logos> {
  const out: Logos = new Map()
  if (card.chart?.type !== 'logos') return out
  await Promise.all(
    card.chart.rows.slice(0, 12).map(async (r) => {
      if (!r.domain || !r.logo) return
      try {
        const res = await fetch(r.logo, { signal: AbortSignal.timeout(2500) })
        const type = res.headers.get('content-type') ?? ''
        if (!res.ok || !IMAGE_TYPES.test(type)) return
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.byteLength > 400_000) return
        out.set(r.domain, `data:${type.split(';')[0]};base64,${buf.toString('base64')}`)
      } catch {
        // letter tile
      }
    }),
  )
  return out
}

export interface RenderOptions {
  variant?: CardVariant
  download?: string | null
}

/** Renders a card to a PNG response. */
export async function renderCard(card: CardSpec, frame: CardFrame, opts: RenderOptions = {}): Promise<ImageResponse> {
  const variant = opts.variant ?? 'x'
  const [fonts, logos] = await Promise.all([loadFonts(), loadLogos(card)])
  return new ImageResponse(cardElement(card, frame, variant, logos), {
    ...SIZES[variant],
    fonts,
    headers: {
      'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
      ...(opts.download ? { 'Content-Disposition': `attachment; filename="${opts.download}"` } : {}),
    },
  })
}
