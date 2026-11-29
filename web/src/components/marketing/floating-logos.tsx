import { CompanyLogo } from './company-logo'

export interface FloatingLogo {
  name: string
  logo: string
}

/** Shown when the live company list is unavailable, so the hero never renders empty. */
export const FALLBACK_HERO_LOGOS: FloatingLogo[] = [
  { name: 'Stripe', logo: '/stripelogo.png' },
  { name: 'Spotify', logo: '/spotify.png' },
  { name: 'Databricks', logo: '/databrickslogo.png' },
  { name: 'Dropbox', logo: '/dropboxlogo.png' },
]

/** Motion per logo (drift distance in px, tilt in degrees, loop seconds, start offset), so no two move in step. */
const MOTION = [
  { dx: 12, dy: -10, rot: -5, dur: 7.5, delay: 0 },
  { dx: -10, dy: 12, rot: 6, dur: 8.5, delay: -2 },
  { dx: -10, dy: 11, rot: 4, dur: 9, delay: -4 },
  { dx: 12, dy: -11, rot: -4, dur: 7, delay: -1 },
  { dx: 12, dy: 10, rot: 5, dur: 8, delay: -3 },
  { dx: -12, dy: -10, rot: -6, dur: 9.5, delay: -5 },
  { dx: 10, dy: -12, rot: -4, dur: 7.8, delay: -6 },
  { dx: -12, dy: 10, rot: 5, dur: 8.2, delay: -2.5 },
  { dx: -10, dy: 12, rot: 5, dur: 8.8, delay: -1.5 },
  { dx: 10, dy: 11, rot: -5, dur: 7.4, delay: -4.5 },
  { dx: 12, dy: -10, rot: -6, dur: 9.2, delay: -3.5 },
  { dx: -10, dy: -12, rot: 4, dur: 8.4, delay: -5.5 },
] as const

/** Even vertical step (% of hero height) between logos on one side. */
const STEP = 15
/** Distance (%) from the screen edge: columns zigzag between outer and inner for an even, relaxed rhythm. */
const OUTER = 4
const INNER = 10

/**
 * Fixed slots in the side gutters of the hero, interleaving left and right. Each side is evenly spaced top to
 * bottom and zigzags between an outer and inner column; the right side is shifted down by half a step and starts
 * on the opposite column, so the two sides mirror each other without lining up row for row.
 */
const SLOTS = MOTION.map((m, i) => {
  const side = i % 2 === 0 ? 'left' : 'right'
  const n = Math.floor(i / 2)
  const flip = side === 'left' ? 0 : 1
  return {
    side,
    x: (n + flip) % 2 === 0 ? OUTER : INNER,
    y: 5 + n * STEP + (side === 'right' ? STEP / 2 - 1 : 0),
    ...m,
  } as const
})


/**
 * Company logos drifting around the hero. Every logo sits on the same fixed-size rounded tile, so differently shaped
 * source images all read as one set. Decorative only: hidden from assistive tech, ignores pointer events, and is
 * hidden below xl where there is no gutter beside the hero copy. Motion is disabled for reduced-motion users.
 */
export function FloatingLogos({ logos }: { logos: FloatingLogo[] }) {
  const items = logos.slice(0, SLOTS.length)

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden overflow-hidden xl:block">
      {items.map((c, i) => {
        const s = SLOTS[i]
        return (
          <div
            key={c.name}
            className="absolute"
            style={{ top: `${s.y}%`, ...(s.side === 'left' ? { left: `${s.x}%` } : { right: `${s.x}%` }) }}
          >
            <div
              className="hero-logo-float flex size-16 items-center justify-center rounded-2xl border border-gray-200 bg-white shadow-lg shadow-black/5"
              style={
                {
                  '--float-dx': `${s.dx}px`,
                  '--float-dy': `${s.dy}px`,
                  '--float-rot': `${s.rot}deg`,
                  '--float-dur': `${s.dur}s`,
                  '--float-delay': `${s.delay}s`,
                } as React.CSSProperties
              }
            >
              <CompanyLogo name={c.name} src={c.logo} size={40} />
            </div>
          </div>
        )
      })}
    </div>
  )
}
