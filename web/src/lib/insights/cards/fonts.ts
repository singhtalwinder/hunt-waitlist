import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const FILES = [
  { weight: 500 as const, file: 'jakarta-500.woff' },
  { weight: 700 as const, file: 'jakarta-700.woff' },
  { weight: 800 as const, file: 'jakarta-800.woff' },
]

let cached: Promise<{ name: string; data: ArrayBuffer; weight: 500 | 700 | 800; style: 'normal' }[]> | null = null

/** Plus Jakarta Sans, the brand typeface, read once per server instance. Files live in web/assets/fonts. */
export function loadFonts() {
  cached ??= Promise.all(
    FILES.map(async ({ weight, file }) => {
      const buf = await readFile(join(process.cwd(), 'assets', 'fonts', file))
      return { name: 'Jakarta', data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight, style: 'normal' as const }
    }),
  ).catch((e) => {
    cached = null
    throw e
  })
  return cached
}
