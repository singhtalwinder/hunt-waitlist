'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Company logo that fills its rounded square edge to edge. Near-square icons are cropped to fill (no white gaps);
 * wide logos are contained instead, so they are never cut off. Falls back to a letter when no icon loads.
 */
export function CompanyLogo({ name, src, size = 28 }: { name: string; src: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  const [fit, setFit] = useState<'cover' | 'contain'>('cover')
  const ref = useRef<HTMLImageElement>(null)

  const inspect = (img: HTMLImageElement) => {
    if (img.naturalWidth === 0) return
    const ratio = img.naturalWidth / img.naturalHeight
    setFit(ratio >= 0.8 && ratio <= 1.25 ? 'cover' : 'contain')
  }

  // An image can load or fail before hydration attaches handlers, so check once on mount.
  useEffect(() => {
    const img = ref.current
    if (!img?.complete) return
    if (img.naturalWidth === 0) setFailed(true)
    else inspect(img)
  }, [])

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white"
      style={{ width: size, height: size }}
    >
      {failed ? (
        <span className="text-xs font-bold text-gray-500" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={ref}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => inspect(e.currentTarget)}
          onError={() => setFailed(true)}
          className={`h-full w-full ${fit === 'cover' ? 'object-cover' : 'object-contain p-1'}`}
        />
      )}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-black/10" />
    </span>
  )
}
