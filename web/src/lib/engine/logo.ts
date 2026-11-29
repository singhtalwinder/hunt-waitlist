import { createHash } from 'node:crypto'
import * as cheerio from 'cheerio'
import { selectAll } from '@/lib/db/paginate'
import { fetchHtml, mapLimit, USER_AGENT } from './http'
import type { ServiceClient } from '@/lib/supabase/service'

export const LOGO_BUCKET = 'company-logos'
const MAX_LOGO_BYTES = 1024 * 1024
const MIN_PIXELS = 64
/** The favicon service often only has 32 to 48px icons; still crisp enough at the sizes we render. */
const MIN_FALLBACK_PIXELS = 32

export type ImageKind = 'png' | 'jpeg' | 'webp' | 'svg'

export interface LogoImage {
  bytes: Uint8Array
  kind: ImageKind
  /** Shorter side in pixels; SVG is vector so counts as very large. */
  size: number
}

const VECTOR_SIZE = 10_000
/** Big enough to stay sharp at 2x on the 28 to 40px slots we render. */
export const CRISP_PIXELS = 96

const CONTENT_TYPE: Record<ImageKind, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

/** Only fetch public http(s) hosts, since icon URLs come from third-party HTML. */
export function isPublicHttpUrl(url: URL): boolean {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false
  if (host.startsWith('[')) return false // IPv6 literals
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return false
  }
  return true
}

interface Candidate {
  url: string
  score: number
}

/** Logos in light/inverted colours vanish on our white cards. */
const LIGHT_VARIANT = /(white|light|inverse|inverted|negative|reverse|dark-?mode)/i

function jsonLdLogos(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) value.forEach((v) => jsonLdLogos(v, out))
  else if (value && typeof value === 'object') {
    for (const [key, v] of Object.entries(value)) {
      if (key === 'logo' || key === 'image') {
        const url = typeof v === 'string' ? v : v && typeof v === 'object' && 'url' in v ? (v as { url: unknown }).url : null
        if (key === 'logo' && typeof url === 'string') out.push(url)
      } else jsonLdLogos(v, out)
    }
  }
  return out
}

/** Icon URLs on a page, best first: schema.org logo, apple-touch-icons and SVGs beat tiny favicons. */
export function logoCandidates(html: string, baseUrl: string): string[] {
  const $ = cheerio.load(html)
  const found = new Map<string, Candidate>()
  const add = (href: string | undefined, score: number) => {
    if (!href) return
    try {
      const url = new URL(href, baseUrl)
      if (!isPublicHttpUrl(url) || /\.ico(\?|$)/i.test(url.pathname)) return
      if (LIGHT_VARIANT.test(url.pathname)) return
      const prev = found.get(url.href)
      if (!prev || prev.score < score) found.set(url.href, { url: url.href, score })
    } catch {
      /* ignore malformed href */
    }
  }

  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      for (const logo of jsonLdLogos(JSON.parse($(el).text()))) add(logo, 960)
    } catch {
      /* invalid JSON-LD */
    }
  })

  $('link[rel][href]').each((_, el) => {
    const rel = ($(el).attr('rel') ?? '').toLowerCase().split(/\s+/)
    const href = $(el).attr('href')
    const sizes = Math.max(0, ...($(el).attr('sizes') ?? '').split(/\s+/).map((s) => Number(s.split('x')[0]) || 0))
    const isSvg = /svg/i.test($(el).attr('type') ?? '') || /\.svg(\?|$)/i.test(href ?? '')
    if (rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')) add(href, 1000 + sizes)
    else if (rel.includes('icon')) add(href, isSvg ? 900 : 100 + sizes)
  })

  // The site's own header logo, when marked up as one.
  $('header img, nav img, [class*="logo" i] img, img[class*="logo" i], img[alt*="logo" i]')
    .slice(0, 6)
    .each((_, el) => {
      const src = $(el).attr('src')
      add(src, /\.svg(\?|$)/i.test(src ?? '') ? 800 : 700)
    })

  add('/apple-touch-icon.png', 50)
  return [...found.values()].sort((a, b) => b.score - a.score).map((c) => c.url)
}

/** Largest icon declared in the page's web app manifest, if any. */
export async function manifestIcons(html: string, baseUrl: string): Promise<string[]> {
  try {
    const href = cheerio.load(html)('link[rel="manifest"]').attr('href')
    if (!href) return []
    const url = new URL(href, baseUrl)
    if (!isPublicHttpUrl(url)) return []
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(6_000) })
    if (!res.ok) return []
    const manifest = (await res.json()) as { icons?: { src?: string; sizes?: string; purpose?: string }[] }
    return (manifest.icons ?? [])
      .filter((i) => i.src && !/maskable/.test(i.purpose ?? ''))
      .map((i) => ({ src: i.src as string, px: Math.max(0, ...(i.sizes ?? '').split(/\s+/).map((x) => Number(x.split('x')[0]) || 0)) }))
      .sort((a, b) => b.px - a.px)
      .map((i) => new URL(i.src, url).href)
  } catch {
    return []
  }
}

/** Identifies a downloaded logo and rejects anything that is not a usable, square-ish image. */
function jpegSize(bytes: Uint8Array): { w: number; h: number } | null {
  let i = 2
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null
    const marker = bytes[i + 1]
    const len = (bytes[i + 2] << 8) | bytes[i + 3]
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: (bytes[i + 5] << 8) | bytes[i + 6], w: (bytes[i + 7] << 8) | bytes[i + 8] }
    }
    i += 2 + len
  }
  return null
}

function webpSize(b: Uint8Array): { w: number; h: number } | null {
  const tag = String.fromCharCode(b[12], b[13], b[14], b[15])
  if (tag === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
  if (tag === 'VP8 ') return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff }
  if (tag === 'VP8L') {
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 }
  }
  return null
}

export function inspectImage(bytes: Uint8Array, minPixels = MIN_PIXELS): LogoImage | null {
  if (bytes.length < 200 || bytes.length > MAX_LOGO_BYTES) return null
  const startsWith = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)

  if (startsWith(0x89, 0x50, 0x4e, 0x47)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const w = view.getUint32(16)
    const h = view.getUint32(20)
    if (Math.min(w, h) < minPixels || w / h > 2 || h / w > 2) return null
    return { bytes, kind: 'png', size: Math.min(w, h) }
  }
  if (startsWith(0xff, 0xd8)) {
    const size = jpegSize(bytes)
    return size && Math.min(size.w, size.h) >= minPixels && size.w / size.h <= 2 && size.h / size.w <= 2
      ? { bytes, kind: 'jpeg', size: Math.min(size.w, size.h) }
      : null
  }
  if (startsWith(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) {
    const size = webpSize(bytes)
    return size && Math.min(size.w, size.h) >= minPixels && size.w / size.h <= 2 && size.h / size.w <= 2
      ? { bytes, kind: 'webp', size: Math.min(size.w, size.h) }
      : null
  }

  const head = new TextDecoder().decode(bytes.slice(0, 2000)).toLowerCase()
  if (head.includes('<svg')) {
    const text = new TextDecoder().decode(bytes)
    if (/<script|onload=|<foreignobject/i.test(text)) return null
    const box = text.match(/viewbox\s*=\s*["']\s*[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)/i)
    if (box) {
      const ratio = Number(box[1]) / Number(box[2])
      if (!(ratio >= 0.5 && ratio <= 2)) return null
    }
    return { bytes, kind: 'svg', size: VECTOR_SIZE }
  }
  return null
}

async function downloadImage(url: string, minPixels = MIN_PIXELS): Promise<LogoImage | null> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.5' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok || !isPublicHttpUrl(new URL(res.url || url))) return null
    const declared = Number(res.headers.get('content-length') ?? 0)
    if (declared > MAX_LOGO_BYTES) return null
    return inspectImage(new Uint8Array(await res.arrayBuffer()), minPixels)
  } catch {
    return null
  }
}

/** Google's favicon service: lower quality, but covers sites with no usable icon markup. */
export const googleFaviconUrl = (domain: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`

export interface FoundLogo extends LogoImage {
  source: 'site' | 'favicon-service'
}

const MAX_TRIES = 6

/**
 * Finds the best logo for a company website. Stops at the first crisp one; otherwise keeps the largest seen.
 * With `beat`, only returns a logo that is clearly sharper than the one already stored, and skips the favicon service.
 */
export async function findLogo(domain: string, website: string | null, opts: { beat?: number } = {}): Promise<FoundLogo | null> {
  const primary = website && /^https?:\/\//.test(website) ? website : `https://${domain}`
  let best: FoundLogo | null = null
  const consider = (image: LogoImage | null) => {
    if (image && (!best || image.size > best.size)) best = { ...image, source: 'site' }
    return !!best && best.size >= CRISP_PIXELS
  }

  for (const home of [primary, `https://www.${domain}`]) {
    try {
      if (!isPublicHttpUrl(new URL(home))) continue
      const page = await fetchHtml(home, { retries: 0, timeoutMs: 10_000, allowHttpErrors: true })
      if (page.status >= 400) continue
      const urls = [...new Set([...logoCandidates(page.body, page.url), ...(await manifestIcons(page.body, page.url))])]
      for (const url of urls.slice(0, MAX_TRIES)) {
        if (consider(await downloadImage(url))) return best
      }
      break // page loaded: the www variant will not differ
    } catch {
      /* unreachable: try the next variant */
    }
  }

  const upgrading = opts.beat !== undefined
  if (!best && !upgrading) {
    const fallback = await downloadImage(googleFaviconUrl(domain), MIN_FALLBACK_PIXELS)
    return fallback ? { ...fallback, source: 'favicon-service' } : null
  }
  const found = best as FoundLogo | null
  if (upgrading && found && found.size < Math.max(CRISP_PIXELS, (opts.beat ?? 0) * 1.5)) return null
  return found
}

let bucketReady = false
async function ensureBucket(db: ServiceClient) {
  if (bucketReady) return
  const { error } = await db.storage.getBucket(LOGO_BUCKET)
  if (error) {
    const created = await db.storage.createBucket(LOGO_BUCKET, {
      public: true,
      fileSizeLimit: MAX_LOGO_BYTES,
      allowedMimeTypes: Object.values(CONTENT_TYPE),
    })
    if (created.error && !/already exists/i.test(created.error.message)) throw created.error
  }
  bucketReady = true
}

/** Uploads a logo and returns its public URL. */
export async function storeLogo(db: ServiceClient, domain: string, image: LogoImage): Promise<string> {
  await ensureBucket(db)
  const ext = image.kind === 'jpeg' ? 'jpg' : image.kind
  const path = `${domain.toLowerCase()}.${ext}`
  const { error } = await db.storage.from(LOGO_BUCKET).upload(path, image.bytes, {
    contentType: CONTENT_TYPE[image.kind],
    upsert: true,
    cacheControl: '604800',
  })
  if (error) throw error
  const version = createHash('sha1').update(image.bytes).digest('hex').slice(0, 8)
  return `${db.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl}?v=${version}`
}

const storagePath = (url: string) => decodeURIComponent(new URL(url).pathname.split(`/${LOGO_BUCKET}/`)[1] ?? '')

export interface LogoBackfillStats {
  tried: number
  saved: number
  fromSite: number
  fromFaviconService: number
  failed: number
}

/** Fills `companies.logo_url` for companies with open roles and no logo yet, biggest employers first. */
export async function backfillLogos(db: ServiceClient, opts: { limit?: number; concurrency?: number } = {}): Promise<LogoBackfillStats> {
  const { data, error } = await db
    .from('companies')
    .select('id, domain, website')
    .is('logo_url', null)
    .gt('active_job_count', 0)
    .order('active_job_count', { ascending: false })
    .limit(opts.limit ?? 2000)
  if (error) throw error

  const stats: LogoBackfillStats = { tried: data.length, saved: 0, fromSite: 0, fromFaviconService: 0, failed: 0 }
  await mapLimit(data, opts.concurrency ?? 8, async (company) => {
    const logo = await findLogo(company.domain, company.website)
    if (!logo) {
      stats.failed++
      return
    }
    const url = await storeLogo(db, company.domain, logo)
    const { error: updateError } = await db.from('companies').update({ logo_url: url }).eq('id', company.id)
    if (updateError) throw updateError
    stats.saved++
    if (logo.source === 'site') stats.fromSite++
    else stats.fromFaviconService++
  })
  return stats
}

export interface LogoUpgradeStats {
  checked: number
  alreadyCrisp: number
  upgraded: number
  noBetterFound: number
}

/** Re-checks stored logos below `below` pixels and swaps in a larger one when the site offers it. */
export async function upgradeLogos(db: ServiceClient, opts: { below?: number; concurrency?: number } = {}): Promise<LogoUpgradeStats> {
  const below = opts.below ?? CRISP_PIXELS
  const rows = await selectAll<{ id: string; domain: string; website: string | null; logo_url: string }>(
    (from, to) =>
      db
        .from('companies')
        .select('id, domain, website, logo_url')
        .gt('active_job_count', 0)
        .like('logo_url', `%/${LOGO_BUCKET}/%`)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: { id: string; domain: string; website: string | null; logo_url: string }[] | null; error: unknown }>,
  )

  const stats: LogoUpgradeStats = { checked: rows.length, alreadyCrisp: 0, upgraded: 0, noBetterFound: 0 }
  await mapLimit(rows, opts.concurrency ?? 8, async (row) => {
    const stored = await downloadImage(row.logo_url, 0)
    const current = stored?.size ?? 0
    if (current >= below) {
      stats.alreadyCrisp++
      return
    }
    const better = await findLogo(row.domain, row.website, { beat: current })
    if (!better) {
      stats.noBetterFound++
      return
    }
    const url = await storeLogo(db, row.domain, better)
    const { error } = await db.from('companies').update({ logo_url: url }).eq('id', row.id)
    if (error) throw error
    const oldPath = storagePath(row.logo_url)
    if (oldPath && oldPath !== storagePath(url)) await db.storage.from(LOGO_BUCKET).remove([oldPath])
    stats.upgraded++
  })
  return stats
}
