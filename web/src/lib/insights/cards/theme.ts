export const COLORS = {
  brand: '#FF4500',
  brandSoft: '#FFD9C9',
  ink: '#0C0A09',
  body: '#44403C',
  muted: '#78716C',
  track: '#F5F5F4',
  line: '#E7E5E4',
  bar: '#D6D3D1',
  bg: '#FFFFFF',
  cream: '#FFF7F2',
}

export type CardVariant = 'x' | 'og'

/** Pixel sizes. Cards are laid out at 1600 x 900 and scaled for the 1200 x 630 social preview. */
export const SIZES: Record<CardVariant, { width: number; height: number }> = {
  x: { width: 1600, height: 900 },
  og: { width: 1200, height: 630 },
}

/** Scale function: `u(40)` is 40 px on the X card and 30 px on the OG card. */
export function unit(variant: CardVariant): (n: number) => number {
  const k = SIZES[variant].width / 1600
  return (n) => Math.round(n * k * 100) / 100
}
