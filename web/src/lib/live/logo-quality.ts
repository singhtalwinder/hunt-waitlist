/** Same floor the logo pipeline uses for a stored icon; smaller sources look blocky when stretched. */
const MIN_SOURCE_PX = 64

/**
 * Whether a loaded logo is sharp enough to show at `displaySize` CSS pixels.
 * Tiny favicons (16–48px) look blocky when stretched; SVGs stay crisp at any size.
 */
export function logoIsCrisp(naturalWidth: number, naturalHeight: number, displaySize: number, src: string): boolean {
  if (naturalWidth <= 0 || naturalHeight <= 0) return false
  if (/\.svg(\?|#|$)/i.test(src)) return true
  return Math.min(naturalWidth, naturalHeight) >= Math.max(displaySize, MIN_SOURCE_PX)
}
