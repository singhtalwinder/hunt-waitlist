import 'server-only'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const cache = new Map<string, { width: number; height: number } | null>()

/** Reads the viewBox of a local SVG in /public so the <img> can reserve space and avoid layout shift. */
export function readSvgSize(src: string): { width: number; height: number } | null {
  if (!src.startsWith('/') || !src.endsWith('.svg')) return null
  if (cache.has(src)) return cache.get(src) ?? null
  let size: { width: number; height: number } | null = null
  try {
    const svg = readFileSync(path.join(process.cwd(), 'public', src), 'utf8')
    const m = svg.match(/viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/)
    if (m) size = { width: Number(m[1]), height: Number(m[2]) }
  } catch {
    size = null
  }
  cache.set(src, size)
  return size
}
