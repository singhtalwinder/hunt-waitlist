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

/**
 * Fixed slots in the side gutters of the hero, alternating left / right. `x` is the distance from the nearest
 * edge, `y` is the top offset (both %). `dx`/`dy`/`rot` are the drift amplitude, `dur`/`delay` the timing, so no two
 * logos move in step.
 */
const SLOTS = [
  { side: 'left', x: 4, y: 8, dx: 14, dy: -18, rot: -5, dur: 7.5, delay: 0 },
  { side: 'right', x: 5, y: 12, dx: -12, dy: 16, rot: 6, dur: 8.5, delay: -2 },
  { side: 'left', x: 12, y: 34, dx: -10, dy: 20, rot: 4, dur: 9, delay: -4 },
  { side: 'right', x: 11, y: 38, dx: 14, dy: -14, rot: -4, dur: 7, delay: -1 },
  { side: 'left', x: 3, y: 60, dx: 16, dy: 12, rot: 5, dur: 8, delay: -3 },
  { side: 'right', x: 4, y: 64, dx: -14, dy: -18, rot: -6, dur: 9.5, delay: -5 },
  { side: 'left', x: 13, y: 82, dx: 10, dy: -16, rot: -4, dur: 7.8, delay: -6 },
  { side: 'right', x: 12, y: 84, dx: -16, dy: 12, rot: 5, dur: 8.2, delay: -2.5 },
  { side: 'left', x: 9, y: 21, dx: -12, dy: 14, rot: 5, dur: 8.8, delay: -1.5 },
  { side: 'right', x: 9, y: 25, dx: 12, dy: 18, rot: -5, dur: 7.4, delay: -4.5 },
  { side: 'left', x: 8, y: 71, dx: 14, dy: -14, rot: -6, dur: 9.2, delay: -3.5 },
  { side: 'right', x: 3, y: 40, dx: -10, dy: -16, rot: 4, dur: 8.4, delay: -5.5 },
] as const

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
