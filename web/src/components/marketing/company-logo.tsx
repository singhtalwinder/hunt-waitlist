'use client'

import { useEffect, useRef, useState } from 'react'

/** Company logo with a lettered fallback when the icon service has nothing for the domain. */
export function CompanyLogo({ name, src, size = 28 }: { name: string; src: string; size?: number }) {
  const [failed, setFailed] = useState(false)
  const ref = useRef<HTMLImageElement>(null)

  // An image can fail before hydration attaches onError, so check once on mount.
  useEffect(() => {
    const img = ref.current
    if (img?.complete && img.naturalWidth === 0) setFailed(true)
  }, [])

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-white"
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
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-contain p-0.5"
        />
      )}
    </span>
  )
}
