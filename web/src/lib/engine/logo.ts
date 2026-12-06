import { createHash } from 'node:crypto'
import * as cheerio from 'cheerio'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { isPlaceholderDomain } from '@/lib/companies/identity'
import { boardLogoUrls } from './ats/board-logo'
import { fetchHtml, mapLimit, USER_AGENT } from './http'
import { rootDomain } from './text'

export const LOGO_BUCKET = 'company-logos'
const MAX_LOGO_BYTES = 1024 * 1024
const MIN_PIXELS = 64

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

/** A class that marks a strip of other companies' marks, not this company's. */
function isLogoWallClass(cls: string): boolean {
  return cls.split(/\s+/).some(
    (tok) => /logos/i.test(tok) || /(?:customer|client|partner|press|trusted|testimonial)s?[-_]?logo/i.test(tok),
  )
}

/** True when `el` sits in a customer/press/partner strip rather than the site's own header mark. */
function inLogoWall($: cheerio.CheerioAPI, el: Parameters<cheerio.CheerioAPI>[0]): boolean {
  let node = $(el)
  for (let i = 0; i < 6 && node.length; i++) {
    if (isLogoWallClass(node.attr('class') ?? '')) return true
    if (node.children('img').length >= 3) return true
    node = node.parent()
  }
  return false
}

const GENERIC_ALT = /^(the\s+|our\s+|site\s+|company\s+)*(logo|brand|icon|image|home|header|mark)$/i

function compactBrand(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

/**
 * True when the image's alt names some other company than the site we are fetching a logo for.
 * Empty and generic alts ("logo", "company logo") are left alone; the logo-wall check covers those.
 */
export function altNamesOtherBrand(alt: string | undefined, name: string | null | undefined, domain: string): boolean {
  const text = (alt ?? '').trim()
  if (!text || GENERIC_ALT.test(text)) return false
  const token = compactBrand(text.replace(/\blogo\b/gi, ''))
  if (token.length < 3) return false
  const stem = compactBrand(domain.split('.')[0] ?? '')
  const brand = compactBrand(name ?? '')
  if (stem && (token.includes(stem) || stem.includes(token))) return false
  if (brand && (token.includes(brand) || brand.includes(token))) return false
  return true
}

/** Icon URLs on a page, best first: schema.org logo, apple-touch-icons and SVGs beat tiny favicons. */
export function logoCandidates(html: string, baseUrl: string, name?: string | null): string[] {
  const $ = cheerio.load(html)
  const domain = rootDomain(baseUrl) ?? ''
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

  // The site's own header logo, when marked up as one. Customer/press strips also have "logo" in a class
  // (`msh-logos`, `customer-logos`) and would otherwise win: a near-square client SVG passes the aspect
  // check while the company's own wordmark is too wide.
  const pageImgs: { src: string; score: number }[] = []
  $('header img, nav img, [class*="logo" i] img, img[class*="logo" i], img[alt*="logo" i]').each((_, el) => {
    if (inLogoWall($, el)) return
    const src = $(el).attr('src')
    if (!src || altNamesOtherBrand($(el).attr('alt'), name, domain)) return
    pageImgs.push({ src, score: /\.svg(\?|$)/i.test(src) ? 800 : 700 })
  })
  for (const img of pageImgs.slice(0, 6)) add(img.src, img.score)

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

/** `maxRatio` is how much wider than tall (or taller than wide) the image may be; scraped site icons stay near-square. */
export function inspectImage(bytes: Uint8Array, minPixels = MIN_PIXELS, maxRatio = 2): LogoImage | null {
  if (bytes.length < 200 || bytes.length > MAX_LOGO_BYTES) return null
  const startsWith = (...sig: number[]) => sig.every((b, i) => bytes[i] === b)

  if (startsWith(0x89, 0x50, 0x4e, 0x47)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const w = view.getUint32(16)
    const h = view.getUint32(20)
    if (Math.min(w, h) < minPixels || w / h > maxRatio || h / w > maxRatio) return null
    return { bytes, kind: 'png', size: Math.min(w, h) }
  }
  if (startsWith(0xff, 0xd8)) {
    const size = jpegSize(bytes)
    return size && Math.min(size.w, size.h) >= minPixels && size.w / size.h <= maxRatio && size.h / size.w <= maxRatio
      ? { bytes, kind: 'jpeg', size: Math.min(size.w, size.h) }
      : null
  }
  if (startsWith(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45) {
    const size = webpSize(bytes)
    return size && Math.min(size.w, size.h) >= minPixels && size.w / size.h <= maxRatio && size.h / size.w <= maxRatio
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
      if (!(ratio >= 1 / maxRatio && ratio <= maxRatio)) return null
    }
    return { bytes, kind: 'svg', size: VECTOR_SIZE }
  }
  return null
}

async function downloadImage(url: string, minPixels = MIN_PIXELS, maxRatio = 2): Promise<LogoImage | null> {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, Accept: 'image/*,*/*;q=0.5' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok || !isPublicHttpUrl(new URL(res.url || url))) return null
    const declared = Number(res.headers.get('content-length') ?? 0)
    if (declared > MAX_LOGO_BYTES) return null
    return inspectImage(new Uint8Array(await res.arrayBuffer()), minPixels, maxRatio)
  } catch {
    return null
  }
}

/** Google's favicon service: lower quality, but covers sites with no usable icon markup. */
export const googleFaviconUrl = (domain: string) => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=256`

export interface FoundLogo extends LogoImage {
  source: 'site' | 'catalog' | 'favicon-service' | 'board' | 'logo-dev'
}

const MAX_TRIES = 6
/** A logo the company uploaded to its board may be a wordmark; the logo tile fits those inside the square, so a few times wider is fine. */
const BOARD_LOGO_MAX_RATIO = 3

export interface ItunesApp {
  sellerUrl?: string
  artworkUrl512?: string
}

/** App Store artwork whose seller site is this company, so a name search cannot pick a different brand. */
export function itunesArtworkUrl(apps: readonly ItunesApp[], domain: string): string | null {
  const wanted = rootDomain(domain)
  if (!wanted) return null
  for (const app of apps) {
    if (!app.sellerUrl || !app.artworkUrl512) continue
    if (rootDomain(app.sellerUrl) === wanted) return app.artworkUrl512
  }
  return null
}

/** Official-website values Wikidata stores on P856, with and without www. */
export function wikidataWebsiteValues(domain: string, website: string | null): string[] {
  const hosts = new Set<string>()
  const add = (raw: string) => {
    try {
      const host = (raw.includes('://') ? new URL(raw).hostname : raw).toLowerCase().replace(/^www\./, '')
      if (host) hosts.add(host)
    } catch {
      /* ignore */
    }
  }
  add(domain)
  if (website) add(website)
  return [...hosts].flatMap((host) => [`https://${host}/`, `https://www.${host}/`, `http://${host}/`, `http://www.${host}/`])
}

/** Wikimedia FilePath as a 512px raster so wide wordmarks fail the aspect check instead of sneaking through as SVG. */
export function commonsThumbUrl(filePath: string): string {
  const url = filePath.replace(/^http:/, 'https:')
  return `${url}${url.includes('?') ? '&' : '?'}width=512`
}

/** Walks `items` in daily windows so a stuck failure at the front cannot starve everyone behind it. */
export function rotatingSlice<T>(items: readonly T[], take: number, day: number): T[] {
  if (take <= 0 || items.length === 0) return []
  if (items.length <= take) return [...items]
  const offset = ((day * take) % items.length + items.length) % items.length
  return [...items, ...items].slice(offset, offset + take)
}

async function appStoreIcon(domain: string, name?: string): Promise<LogoImage | null> {
  const terms = [...new Set([name?.trim(), domain.split('.')[0]].filter((t): t is string => !!t && t.length >= 2))]
  for (const term of terms) {
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=software&limit=8`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) continue
      const data = (await res.json()) as { results?: ItunesApp[] }
      const url = itunesArtworkUrl(data.results ?? [], domain)
      if (!url) continue
      const image = await downloadImage(url)
      if (image) return image
    } catch {
      /* next term */
    }
  }
  return null
}

async function wikidataIcon(domain: string, website: string | null): Promise<LogoImage | null> {
  const values = wikidataWebsiteValues(domain, website)
  if (!values.length) return null
  const query = `SELECT ?logo WHERE { VALUES ?url { ${values.map((u) => `<${u}>`).join(' ')} } ?item wdt:P856 ?url . ?item wdt:P154 ?logo . } LIMIT 1`
  try {
    const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/sparql-results+json,application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return null
    const data = (await res.json()) as { results?: { bindings?: { logo?: { value?: string } }[] } }
    const file = data.results?.bindings?.[0]?.logo?.value
    if (!file) return null
    return downloadImage(commonsThumbUrl(file))
  } catch {
    return null
  }
}

/** Logo.dev's logo for a brand: square-ish, and they report the real size of their source image. */
const LOGO_DEV_RATIO = 3
const LOGO_DEV_OPAQUE_RATIO = 1.25
const LOGO_DEV_HOST = 'img.logo.dev'
/** Most paid lookups one process makes, so a bad loop or a huge queue cannot run up the bill. */
const LOGO_DEV_MAX_LOOKUPS = Number(process.env.LOGO_DEV_MAX_LOOKUPS) || 500
let logoDevLookups = 0
let logoDevStopped = false

/**
 * The address to download from, out of Logo.dev's `GET /v2/brands/logo` answer. Null when the brand is not ready, has no
 * logo, or its source image is too small or too wide to be worth keeping. Pure: nothing is fetched here.
 */
export function logoDevDownloadUrl(body: unknown): string | null {
  const data = (body as { data?: { status?: string; url?: unknown; source?: { width?: unknown; height?: unknown; is_vector?: unknown; has_transparency?: unknown } } } | null)?.data
  if (!data || data.status !== 'ready' || typeof data.url !== 'string') return null
  const { width, height, is_vector: vector, has_transparency: transparent } = data.source ?? {}
  if (!vector && typeof width === 'number' && typeof height === 'number' && width > 0 && height > 0) {
    const ratio = Math.max(width / height, height / width)
    if (Math.min(width, height) < MIN_PIXELS || ratio > LOGO_DEV_RATIO) return null
    // An opaque image that is clearly not square is a page screenshot or banner, not a logo (a real wordmark has a transparent background).
    if (!transparent && ratio > LOGO_DEV_OPAQUE_RATIO) return null
  }
  try {
    const url = new URL(data.url)
    // The signed link must be Logo.dev's own image host; never fetch whatever address the answer names.
    if (url.protocol !== 'https:' || url.hostname !== LOGO_DEV_HOST) return null
    url.searchParams.set('format', 'png')
    url.searchParams.set('size', '256')
    return url.href
  } catch {
    return null
  }
}

/**
 * Last resort for a company with a real domain that no free source could give a logo. Uses the Logo.dev API, which is the
 * one their terms allow for keeping a copy of the file (their CDN is for showing logos, not for building our own set).
 * A brand they have not seen yet answers "still indexing" and is not billed, so the next night's retry finds it ready.
 * Needs `LOGO_DEV_SECRET_KEY`; without one this does nothing.
 */
async function logoDevIcon(domain: string): Promise<LogoImage | null> {
  const key = process.env.LOGO_DEV_SECRET_KEY
  if (!key || logoDevStopped || logoDevLookups >= LOGO_DEV_MAX_LOOKUPS) return null
  logoDevLookups++
  try {
    const res = await fetch(`https://api.logo.dev/v2/brands/logo?domain=${encodeURIComponent(domain)}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (res.status === 402 || res.status === 401) {
      // Out of credits or a bad key: retrying every company would only repeat the failure.
      logoDevStopped = true
      console.error(`Logo.dev lookups stopped: HTTP ${res.status}`)
      return null
    }
    if (res.status !== 200) return null // 202 still indexing, 404 not found, 429 rate limited: none billed, try again tomorrow
    const url = logoDevDownloadUrl(await res.json())
    return url ? await downloadImage(url, MIN_PIXELS, LOGO_DEV_RATIO) : null
  } catch {
    return null
  }
}

export interface FindLogoOpts {
  /** Only return a logo clearly sharper than this many pixels; skips the favicon service. */
  beat?: number
  name?: string | null
  /** Homepage we already fetched (evaluation), so we do not hit the site twice. */
  page?: { body: string; url: string }
}

/**
 * Finds the best logo for a company website. Stops at the first crisp one; otherwise keeps the largest seen.
 * After the company's own markup: Wikidata, the App Store (seller URL must match), then Google's favicon service.
 */
export async function findLogo(domain: string, website: string | null, opts: FindLogoOpts = {}): Promise<FoundLogo | null> {
  // A company known only by its job board has no site to take a logo from, and its stand-in domain isn't one (see `findBoardLogo`).
  if (isPlaceholderDomain(domain)) return null
  const primary = website && /^https?:\/\//.test(website) ? website : `https://${domain}`
  const found: { logo: FoundLogo | null } = { logo: null }
  const consider = (image: LogoImage | null, source: FoundLogo['source']) => {
    if (image && (!found.logo || image.size > found.logo.size)) found.logo = { ...image, source }
    return (found.logo?.size ?? 0) >= CRISP_PIXELS
  }

  const pages = opts.page ? [opts.page] : null
  if (pages) {
    const urls = [...new Set([...logoCandidates(pages[0].body, pages[0].url, opts.name), ...(await manifestIcons(pages[0].body, pages[0].url))])]
    for (const url of urls.slice(0, MAX_TRIES)) {
      if (consider(await downloadImage(url), 'site')) return found.logo
    }
  } else {
    for (const home of [primary, `https://www.${domain}`]) {
      try {
        if (!isPublicHttpUrl(new URL(home))) continue
        const page = await fetchHtml(home, { retries: 0, timeoutMs: 10_000, allowHttpErrors: true })
        if (page.status >= 400) continue
        const urls = [...new Set([...logoCandidates(page.body, page.url, opts.name), ...(await manifestIcons(page.body, page.url))])]
        for (const url of urls.slice(0, MAX_TRIES)) {
          if (consider(await downloadImage(url), 'site')) return found.logo
        }
        break // page loaded: the www variant will not differ
      } catch {
        /* unreachable: try the next variant */
      }
    }
  }

  if ((found.logo?.size ?? 0) < CRISP_PIXELS) {
    if (consider(await wikidataIcon(domain, website), 'catalog')) return found.logo
    if (consider(await appStoreIcon(domain, opts.name ?? undefined), 'catalog')) return found.logo
  }

  const upgrading = opts.beat !== undefined
  // Paid, so only when nothing free was sharp, and never while re-checking stored logos (that would bill the same brands every night).
  if ((found.logo?.size ?? 0) < CRISP_PIXELS && !upgrading && consider(await logoDevIcon(domain), 'logo-dev')) return found.logo

  if (!found.logo && !upgrading) {
    const fallback = await downloadImage(googleFaviconUrl(domain), MIN_PIXELS)
    return fallback ? { ...fallback, source: 'favicon-service' } : null
  }
  if (upgrading && found.logo && found.logo.size < Math.max(CRISP_PIXELS, (opts.beat ?? 0) * 1.5)) return null
  return found.logo
}

/** The board a company's jobs are read from, as stored in `company_sources`. */
export interface BoardSource {
  method: string
  ats_slug: string | null
}

const firstSource = (sources: BoardSource | BoardSource[] | null | undefined): BoardSource | null => (Array.isArray(sources) ? sources[0] : sources) ?? null

/**
 * The logo the company uploaded to its job board, for a company with no website to find one on. Only the vendors whose
 * boards are known to carry it are read (`boardLogoUrls`); the vendor's own icon is never taken for the company's.
 * Stops at the first logo that is sharp enough.
 */
export async function findBoardLogo(source: BoardSource | null): Promise<FoundLogo | null> {
  if (!source?.ats_slug) return null
  let best: FoundLogo | null = null
  for (const url of (await boardLogoUrls({ method: source.method as never, atsSlug: source.ats_slug })).slice(0, MAX_TRIES)) {
    const image = await downloadImage(url, MIN_PIXELS, BOARD_LOGO_MAX_RATIO)
    if (image && (!best || image.size > best.size)) best = { ...image, source: 'board' }
    if ((best?.size ?? 0) >= CRISP_PIXELS) break
  }
  return best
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
  fromCatalog: number
  fromFaviconService: number
  /** Paid Logo.dev lookups that found one (the last resort). */
  fromLogoDev: number
  /** Taken from the job board of a company with no website. */
  fromBoard: number
  failed: number
}

async function saveFoundLogo(db: ServiceClient, companyId: string, domain: string, logo: LogoImage): Promise<string> {
  const url = await storeLogo(db, domain, logo)
  const { error } = await db.from('companies').update({ logo_url: url }).eq('id', companyId)
  if (error) throw error
  return url
}

/** Best-effort: find a logo and store it. Used when a company is first activated, so it does not wait for the nightly job. */
export async function saveCompanyLogo(
  db: ServiceClient,
  company: { id: string; domain: string; website: string | null; name?: string | null },
  opts: { page?: { body: string; url: string }; board?: BoardSource | null } = {},
): Promise<string | null> {
  const logo = isPlaceholderDomain(company.domain) ? await findBoardLogo(opts.board ?? null) : await findLogo(company.domain, company.website, { name: company.name, page: opts.page })
  if (!logo) return null
  return saveFoundLogo(db, company.id, company.domain, logo)
}

/**
 * Re-runs lookup for a company that already has a logo (a customer mark stored as its own, a stale file).
 * Replaces the stored file when a mark is found; leaves the existing URL when nothing better comes back.
 */
export async function refreshCompanyLogo(
  db: ServiceClient,
  company: { id: string; domain: string; website: string | null; name?: string | null; logo_url?: string | null; company_sources?: BoardSource | BoardSource[] | null },
): Promise<string | null> {
  const logo = isPlaceholderDomain(company.domain)
    ? await findBoardLogo(firstSource(company.company_sources))
    : await findLogo(company.domain, company.website, { name: company.name })
  if (!logo) return company.logo_url ?? null
  const url = await storeLogo(db, company.domain, logo)
  const { error } = await db.from('companies').update({ logo_url: url }).eq('id', company.id)
  if (error) throw error
  const oldPath = company.logo_url ? storagePath(company.logo_url) : ''
  if (oldPath && oldPath !== storagePath(url)) await db.storage.from(LOGO_BUCKET).remove([oldPath])
  return url
}

/**
 * Finds logos right now for whichever of these companies has none, so a company someone is about to see in their matches
 * does not wait for the nightly backfill. Stops waiting after `deadlineMs` (whatever finished by then is kept) and never throws.
 */
export async function ensureCompanyLogos(
  db: ServiceClient,
  companyIds: readonly string[],
  opts: { deadlineMs?: number; concurrency?: number } = {},
): Promise<{ missing: number; saved: number }> {
  const stats = { missing: 0, saved: 0 }
  try {
    const ids = [...new Set(companyIds)]
    const missing = (
      await Promise.all(
        chunk(ids, 60).map(async (part) => {
          const { data } = await db.from('companies').select('id, domain, website, name, company_sources(method, ats_slug)').in('id', part).is('logo_url', null)
          return data ?? []
        }),
      )
    ).flat()
    stats.missing = missing.length
    if (!missing.length) return stats

    const work = mapLimit(missing, opts.concurrency ?? 8, async (company) => {
      const logo = isPlaceholderDomain(company.domain)
        ? await findBoardLogo(firstSource(company.company_sources))
        : await findLogo(company.domain, company.website, { name: company.name })
      if (!logo) return
      await saveFoundLogo(db, company.id, company.domain, logo)
      stats.saved++
    })
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, opts.deadlineMs ?? 20_000)))])
    clearTimeout(timer)
  } catch (err) {
    console.error('ad-hoc logo lookup failed', err)
  }
  return stats
}

/** Fills `companies.logo_url` for companies with open roles and no logo yet, rotating through the queue each day. */
export async function backfillLogos(db: ServiceClient, opts: { limit?: number; concurrency?: number } = {}): Promise<LogoBackfillStats> {
  const limit = opts.limit ?? 2000
  // The database returns at most 1000 rows per request, so a plain `.limit(limit * 3)` silently capped every run at the
  // top 1000 by job count and the rest of the queue was never reached. Page through it instead.
  type Row = { id: string; domain: string; website: string | null; name: string; company_sources: BoardSource | BoardSource[] | null }
  const data = await selectAll<Row>(
    (from, to) =>
      db
        .from('companies')
        .select('id, domain, website, name, company_sources(method, ats_slug)')
        .is('logo_url', null)
        .gt('active_job_count', 0)
        .order('active_job_count', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
    Math.max(limit * 3, limit),
  )

  const batch = rotatingSlice(data, limit, Math.floor(Date.now() / 86_400_000))
  const stats: LogoBackfillStats = { tried: batch.length, saved: 0, fromSite: 0, fromCatalog: 0, fromFaviconService: 0, fromLogoDev: 0, fromBoard: 0, failed: 0 }
  await mapLimit(batch, opts.concurrency ?? 8, async (company) => {
    const logo = isPlaceholderDomain(company.domain) ? await findBoardLogo(firstSource(company.company_sources)) : await findLogo(company.domain, company.website, { name: company.name })
    if (!logo) {
      stats.failed++
      return
    }
    await saveFoundLogo(db, company.id, company.domain, logo)
    stats.saved++
    if (logo.source === 'board') stats.fromBoard++
    else if (logo.source === 'site') stats.fromSite++
    else if (logo.source === 'catalog') stats.fromCatalog++
    else if (logo.source === 'logo-dev') stats.fromLogoDev++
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
  const rows = await selectAll<{ id: string; domain: string; website: string | null; name: string; logo_url: string }>(
    (from, to) =>
      db
        .from('companies')
        .select('id, domain, website, name, logo_url')
        .gt('active_job_count', 0)
        .like('logo_url', `%/${LOGO_BUCKET}/%`)
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: { id: string; domain: string; website: string | null; name: string; logo_url: string }[] | null; error: unknown }>,
  )

  const stats: LogoUpgradeStats = { checked: rows.length, alreadyCrisp: 0, upgraded: 0, noBetterFound: 0 }
  await mapLimit(rows, opts.concurrency ?? 8, async (row) => {
    const stored = await downloadImage(row.logo_url, 0)
    const current = stored?.size ?? 0
    if (current >= below) {
      stats.alreadyCrisp++
      return
    }
    const better = await findLogo(row.domain, row.website, { beat: current, name: row.name })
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
