'use client'

import { useEffect, useState } from 'react'
import { logoIsCrisp } from '@/lib/live/logo-quality'

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    if (cors) img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/**
 * True when a loaded bitmap is effectively blank on a white tile — fully transparent, or ink so close to white
 * that the mark disappears. Returns false if the canvas is tainted so we do not drop CORS-blocked logos.
 */
export function logoLooksEmpty(img: HTMLImageElement): boolean {
  try {
    const w = Math.min(Math.max(img.naturalWidth, 1), 64)
    const h = Math.min(Math.max(img.naturalHeight, 1), 64)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    ctx.drawImage(img, 0, 0, w, h)
    const { data } = ctx.getImageData(0, 0, w, h)
    let visible = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 16) continue
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) visible++
    }
    return visible < w * h * 0.02
  } catch {
    return false
  }
}

export async function probeCrisp(src: string, displaySize: number): Promise<boolean> {
  if (!src) return false
  let img = await loadImage(src, true)
  const sampled = !!img
  if (!img) img = await loadImage(src, false)
  if (!img) return false
  if (!logoIsCrisp(img.naturalWidth, img.naturalHeight, displaySize, img.currentSrc || img.src)) return false
  return !(sampled && logoLooksEmpty(img))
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
      // eslint-disable-next-line react-hooks/set-state-in-effect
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
