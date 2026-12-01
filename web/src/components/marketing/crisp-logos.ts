'use client'

import { useEffect, useState } from 'react'
import { logoIsCrisp } from '@/lib/live/logo-quality'

export function probeCrisp(src: string, displaySize: number): Promise<boolean> {
  if (!src) return Promise.resolve(false)
  if (/\.svg(\?|#|$)/i.test(src)) return Promise.resolve(true)
  return new Promise((resolve) => {
    const img = new Image()
    img.referrerPolicy = 'no-referrer'
    img.onload = () => resolve(logoIsCrisp(img.naturalWidth, img.naturalHeight, displaySize, img.currentSrc || img.src))
    img.onerror = () => resolve(false)
    img.src = src
  })
}

/** Which of `srcs` are sharp enough to show at `displaySize`. Ready after every url has been probed. */
export function useCrispLogos(srcs: readonly string[], displaySize: number) {
  const key = srcs.join('\0')
  const [crisp, setCrisp] = useState<Set<string>>(() => new Set())
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    const list = key ? [...new Set(key.split('\0'))] : []
    if (!list.length) {
      setCrisp(new Set())
      setReady(true)
      return
    }
    setReady(false)
    Promise.all(list.map(async (src) => ((await probeCrisp(src, displaySize)) ? src : null))).then((ok) => {
      if (cancelled) return
      setCrisp(new Set(ok.filter((s): s is string => !!s)))
      setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [key, displaySize])

  return { crisp, ready }
}
