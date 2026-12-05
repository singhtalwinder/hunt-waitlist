import type { ReactNode } from 'react'
import type { RoleFamily } from '@/lib/engine/classify'

type NamedFamily = Exclude<RoleFamily, 'other'>

const INDIGO = '#635BFF'
const SKY = '#0EA5E9'
const VIOLET = '#8B5CF6'
const TEAL = '#14B8A6'
const INK = '#1F2937'
const ORANGE = '#FF4500'
const PINK = '#EC4899'
const EMERALD = '#10B981'
const AMBER = '#F59E0B'
const BLUE = '#2563EB'
const ROSE = '#F43F5E'
const RED = '#E11D48'
/** Cutouts are painted in the tile colour rather than masked. */
const TILE = '#FFFFFF'

const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** Each mark is drawn on a 24px grid in `currentColor`, coloured per family like a company logo. */
export const ROLE_FAMILY_ICONS = {
  engineering: {
    color: INDIGO,
    glyph: (
      <g {...stroke} strokeWidth="2.8">
        <path d="M8 7 3 12l5 5M16 7l5 5-5 5" />
        <path d="M13.5 5 10.5 19" />
      </g>
    ),
  },
  data: {
    color: SKY,
    glyph: (
      <g fill="currentColor">
        <rect x="3.5" y="13" width="4.6" height="7.5" rx="1.4" />
        <rect x="9.7" y="8" width="4.6" height="12.5" rx="1.4" />
        <rect x="15.9" y="3.5" width="4.6" height="17" rx="1.4" />
      </g>
    ),
  },
  ml_ai: {
    color: VIOLET,
    glyph: (
      <g fill="currentColor">
        <path d="M11 4c.7 4.9 3.1 7.3 8 8-4.9.7-7.3 3.1-8 8-.7-4.9-3.1-7.3-8-8 4.9-.7 7.3-3.1 8-8Z" />
        <path d="M19 2c.3 1.9 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1.1 3-3Z" opacity="0.55" />
      </g>
    ),
  },
  infrastructure: {
    color: TEAL,
    glyph: (
      <g>
        <path fill="currentColor" d="M12 3 21 7.5 12 12 3 7.5 12 3Z" />
        <path {...stroke} strokeWidth="2.4" d="m3 12 9 4.5 9-4.5M3 16.5l9 4.5 9-4.5" />
      </g>
    ),
  },
  security: {
    color: INK,
    glyph: (
      <g>
        <path fill="currentColor" d="M12 2.5 20 5.8v6c0 5-3.4 8.6-8 10.2-4.6-1.6-8-5.2-8-10.2v-6l8-3.3Z" />
        <circle cx="12" cy="10.5" r="2.2" fill={TILE} />
        <rect x="11" y="11.5" width="2" height="4.5" rx="1" fill={TILE} />
      </g>
    ),
  },
  product: {
    color: ORANGE,
    glyph: (
      <g>
        <rect x="3" y="3" width="18" height="18" rx="4.5" fill="currentColor" />
        <rect x="6.5" y="6.5" width="11" height="3.5" rx="1.2" fill={TILE} />
        <rect x="6.5" y="12" width="4.5" height="5.5" rx="1.2" fill={TILE} />
        <rect x="13" y="12" width="4.5" height="5.5" rx="1.2" fill={TILE} opacity="0.6" />
      </g>
    ),
  },
  design: {
    color: PINK,
    glyph: (
      <g fill="currentColor">
        <rect x="10" y="10" width="11" height="11" rx="3" opacity="0.55" />
        <circle cx="9" cy="9" r="6" />
      </g>
    ),
  },
  sales: {
    color: EMERALD,
    glyph: (
      <g {...stroke} strokeWidth="2.8">
        <path d="m3 17 6-6 4 4 8-8" />
        <path d="M15 7h6v6" />
      </g>
    ),
  },
  marketing: {
    color: AMBER,
    glyph: (
      <g fill="currentColor">
        <path d="M3 10v4a1.5 1.5 0 0 0 1.5 1.5H6l1.4 4.3a1 1 0 0 0 1 .7h2a.8.8 0 0 0 .8-1l-1.1-4L17 19V5l-6.9 3.5H4.5A1.5 1.5 0 0 0 3 10Z" />
        <rect x="19" y="9.5" width="2.5" height="5" rx="1.25" />
      </g>
    ),
  },
  customer: {
    color: BLUE,
    glyph: (
      <g>
        <path
          fill="currentColor"
          d="M6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5h-6L7 20.5V16h-.5A2.5 2.5 0 0 1 4 13.5v-8A2.5 2.5 0 0 1 6.5 3Z"
        />
        <circle cx="8.5" cy="9.5" r="1.3" fill={TILE} />
        <circle cx="12" cy="9.5" r="1.3" fill={TILE} />
        <circle cx="15.5" cy="9.5" r="1.3" fill={TILE} />
      </g>
    ),
  },
  operations: {
    color: TEAL,
    glyph: (
      <g fill="currentColor">
        {[0, 45, 90, 135].map((deg) => (
          <rect key={deg} x="10.4" y="2" width="3.2" height="20" rx="1.2" transform={`rotate(${deg} 12 12)`} />
        ))}
        <circle cx="12" cy="12" r="6.8" />
        <circle cx="12" cy="12" r="2.8" fill={TILE} />
      </g>
    ),
  },
  people: {
    color: ROSE,
    glyph: (
      <g fill="currentColor">
        <circle cx="16.5" cy="8" r="2.8" opacity="0.55" />
        <path d="M13.2 13.9a5.6 5.6 0 0 1 3.3-.9c3 0 5 2.6 5 6.5h-5.2c0-2.5-1.2-4.4-3.1-5.6Z" opacity="0.55" />
        <circle cx="9" cy="7.5" r="3.4" />
        <path d="M2.5 19.5c0-3.8 2.8-6.3 6.5-6.3s6.5 2.5 6.5 6.3h-13Z" />
      </g>
    ),
  },
  finance: {
    color: EMERALD,
    glyph: (
      <g fill="currentColor">
        <path d="M10.5 4.6a8.5 8.5 0 1 0 8.9 8.9h-8.9V4.6Z" />
        <path d="M13 2.5v8.5h8.5A8.5 8.5 0 0 0 13 2.5Z" />
      </g>
    ),
  },
  legal: {
    color: INK,
    glyph: (
      <g>
        <g fill="currentColor">
          <rect x="11" y="4" width="2" height="14.5" rx="1" />
          <rect x="7" y="18.5" width="10" height="2.5" rx="1.25" />
          <rect x="4" y="6" width="16" height="2.2" rx="1.1" />
          <path d="M2 13h7a3.5 3.5 0 0 1-7 0ZM15 13h7a3.5 3.5 0 0 1-7 0Z" />
        </g>
        <path {...stroke} strokeWidth="1.4" d="M5.5 8 2.8 13M5.5 8l2.7 5M18.5 8l-2.7 5M18.5 8l2.7 5" />
      </g>
    ),
  },
  hardware: {
    color: ORANGE,
    glyph: (
      <g fill="currentColor">
        {[8.5, 13.5].map((p) => (
          <g key={p}>
            <rect x={p} y="2.5" width="2" height="3.5" rx="0.8" />
            <rect x={p} y="18" width="2" height="3.5" rx="0.8" />
            <rect x="2.5" y={p} width="3.5" height="2" rx="0.8" />
            <rect x="18" y={p} width="3.5" height="2" rx="0.8" />
          </g>
        ))}
        <rect x="6" y="6" width="12" height="12" rx="2.8" />
        <rect x="9.5" y="9.5" width="5" height="5" rx="1.2" fill={TILE} />
      </g>
    ),
  },
  science: {
    color: VIOLET,
    glyph: (
      <g>
        <path
          fill="currentColor"
          d="M9 2.5h6v2h-1v4.8l5.4 8.8a2 2 0 0 1-1.7 3H6.3a2 2 0 0 1-1.7-3L10 9.3V4.5H9v-2Z"
        />
        <circle cx="10" cy="16.8" r="1.3" fill={TILE} />
        <circle cx="13.8" cy="14.6" r="0.9" fill={TILE} />
      </g>
    ),
  },
  healthcare: {
    color: RED,
    glyph: (
      <path
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
        d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6v-6Z"
      />
    ),
  },
  social_services: {
    color: AMBER,
    glyph: (
      <path
        fill="currentColor"
        d="M12 21s-8.5-5.3-8.5-11.4A4.6 4.6 0 0 1 12 6.3a4.6 4.6 0 0 1 8.5 3.3C20.5 15.7 12 21 12 21Z"
      />
    ),
  },
  education: {
    color: BLUE,
    glyph: (
      <g fill="currentColor">
        <path d="M12 3.5 22.5 8.8 12 14 1.5 8.8 12 3.5Z" />
        <path d="M6 11.6v4.2c0 1.9 2.7 3.4 6 3.4s6-1.5 6-3.4v-4.2L12 14.6l-6-3Z" />
        <rect x="19.7" y="9.5" width="1.6" height="7" rx="0.8" />
        <circle cx="20.5" cy="17.2" r="1.4" />
      </g>
    ),
  },
  logistics: {
    color: EMERALD,
    glyph: (
      <g>
        <g fill="currentColor">
          <rect x="1.5" y="5.5" width="13" height="11" rx="1.8" />
          <path d="M15.5 8.5h3.4a1.5 1.5 0 0 1 1.2.6l2.1 2.8a1.5 1.5 0 0 1 .3.9v3.7h-7V8.5Z" />
        </g>
        <circle cx="6.5" cy="17.5" r="2.6" fill="currentColor" stroke={TILE} strokeWidth="1.6" />
        <circle cx="17.5" cy="17.5" r="2.6" fill="currentColor" stroke={TILE} strokeWidth="1.6" />
      </g>
    ),
  },
  skilled_trades: {
    color: AMBER,
    glyph: (
      <g>
        <g fill="currentColor">
          <path d="M3.5 15a8.5 8.5 0 0 1 17 0h-17Z" />
          <rect x="1.5" y="15" width="21" height="3.4" rx="1.7" />
        </g>
        <rect x="10.8" y="5.2" width="2.4" height="7.5" rx="1.2" fill={TILE} />
      </g>
    ),
  },
  retail_hospitality: {
    color: PINK,
    glyph: (
      <g>
        <path
          fill="currentColor"
          d="M4.5 8.5h15l-1.1 11.2a1.5 1.5 0 0 1-1.5 1.3H7.1a1.5 1.5 0 0 1-1.5-1.3L4.5 8.5Z"
        />
        <path {...stroke} strokeWidth="2.4" d="M8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5" />
      </g>
    ),
  },
  media: {
    color: VIOLET,
    glyph: (
      <g>
        <rect x="2.5" y="5" width="19" height="14" rx="4" fill="currentColor" />
        <path d="M10 9.2v5.6l4.9-2.8L10 9.2Z" fill={TILE} />
      </g>
    ),
  },
} satisfies Record<NamedFamily, { color: string; glyph: ReactNode }>

/**
 * Coloured mark on the same white rounded tile and soft shadow as the hero's floating company logos, so the
 * role grid reads as a continuation of them.
 */
export function RoleFamilyIcon({ family }: { family: NamedFamily }) {
  const { color, glyph } = ROLE_FAMILY_ICONS[family]
  return (
    <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white shadow-lg shadow-black/5 ring-1 ring-black/[0.04]">
      <svg width={34} height={34} viewBox="0 0 24 24" aria-hidden="true" style={{ color }}>
        {glyph}
      </svg>
    </span>
  )
}
