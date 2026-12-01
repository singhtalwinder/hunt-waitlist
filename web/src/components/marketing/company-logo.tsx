'use client'

import { useEffect, useRef, useState } from 'react'
import { logoIsCrisp } from '@/lib/live/logo-quality'

/**
 * Company logo that fills its rounded square edge to edge. Near-square icons are cropped to fill (no white gaps);
 * wide logos are contained instead, so they are never cut off. Falls back to a letter when no icon loads.
 */
export function CompanyLogo({
  name,
  src,
  size = 28,
  requireCrisp = false,
  fallback = 'letter',
}: {
  name: string
  src: string
  size?: number
  /** Drop icons whose source pixels are too few for this slot, so tiny favicons are never stretched. */
  requireCrisp?: boolean
  /** `hidden` omits the tile when the icon is missing or too small to stay sharp. */
  fallback?: 'letter' | 'hidden'
}) {
  const [failed, setFailed] = useState(!src)
  const [ready, setReady] = useState(!requireCrisp)
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const ref = useRef<HTMLImageElement>(null)

  const accept = (img: HTMLImageElement) => {
    if (img.naturalWidth === 0) {
      setFailed(true)
      return
    }
    if (requireCrisp && !logoIsCrisp(img.naturalWidth, img.naturalHeight, size, img.currentSrc || img.src || src)) {
      setFailed(true)
      return
    }
    const ratio = img.naturalWidth / img.naturalHeight
    setFit(ratio >= 0.8 && ratio <= 1.25 ? 'cover' : 'contain')
    setReady(true)
  }

  useEffect(() => {
    if (!src) return

    if (requireCrisp) {
      const probe = new Image()
      probe.referrerPolicy = 'no-referrer'
      probe.onload = () => accept(probe)
      probe.onerror = () => setFailed(true)
      probe.src = src
      return
    }

    const img = ref.current
    if (!img?.complete) return
    if (img.naturalWidth === 0) setFailed(true)
    else accept(img)
  }, [src, size, requireCrisp])

  if (failed) {
    if (fallback === 'hidden') return null
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white"
        style={{ width: size, height: size }}
      >
        <span className="text-xs font-bold text-gray-500" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
      </span>
    )
  }

  if (!ready) {
    if (fallback === 'hidden') return null
    return (
      <span
        className="inline-flex shrink-0 overflow-hidden rounded-lg bg-white"
        style={{ width: size, height: size }}
      />
    )
  }

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white"
      style={{ width: size, height: size }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={ref}
        src={src}
        alt=""
        loading={requireCrisp ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={(e) => accept(e.currentTarget)}
        onError={() => setFailed(true)}
        className={`h-full w-full ${fit === 'cover' ? 'object-cover' : 'object-contain p-1'}`}
      />
    </span>
  )
}
