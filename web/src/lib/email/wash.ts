import sharp from 'sharp'

/**
 * Logo image processing that only needs `sharp`, kept apart from the rest of the email images (which pull in `next/og`)
 * so a background job can import it without bundling Next.
 */

/** Google's favicon service: a low-quality mark is enough, since we immediately blur it into a colour wash. */
export const faviconUrl = (domain: string) =>
  `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain.replace(/^www\./i, ''))}&sz=256`

function hostOf(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const host = (value.includes('://') ? new URL(value) : new URL(`https://${value}`)).hostname.toLowerCase().replace(/^www\./, '')
    return host.includes('.') ? host : null
  } catch {
    return null
  }
}

/**
 * Where to get a mark to blur: the stored logo first, then a favicon for each host we know. A missing `logo_url`
 * still has to produce a colour wash, otherwise the teaser card is an empty tile.
 */
export function logoSources(company: { logo_url?: string | null; domain?: string | null; website?: string | null }): string[] {
  const urls: string[] = []
  if (company.logo_url) urls.push(company.logo_url)
  const hosts = [hostOf(company.domain), hostOf(company.website)].filter((h, i, a): h is string => !!h && a.indexOf(h) === i)
  for (const host of hosts) {
    urls.push(faviconUrl(host))
    // Careers hosts are often `brand.co` while the public site (and its favicon) lives on `brand.com`.
    if (/^[a-z0-9-]+\.co$/i.test(host)) urls.push(faviconUrl(`${host.slice(0, -3)}.com`))
  }
  return urls
}

/** A company logo as a 96px PNG on white, or null when there is none or it can't be fetched. */
export async function logoPng(url: string | null | undefined): Promise<Buffer | null> {
  if (!url) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'follow' })
    if (!res.ok) return null
    return await sharp(Buffer.from(await res.arrayBuffer()), { density: 300 })
      .resize(96, 96, { fit: 'contain', background: '#ffffff' })
      .flatten({ background: '#ffffff' })
      .png()
      .toBuffer()
  } catch {
    return null
  }
}

/** First URL that yields a usable PNG. */
export async function firstLogoPng(urls: string[]): Promise<Buffer | null> {
  for (const url of urls) {
    const png = await logoPng(url)
    if (png) return png
  }
  return null
}

/** A logo blurred to a soft colour wash: enough to hint at the brand, nothing to read. A grey tile when there is no logo. */
export async function blurredLogoPng(logo: Buffer | null): Promise<Buffer> {
  const OUT = 88 // 2x of the 44px tile
  const WORK = 352 // blur at 4x so the falloff is smooth, then downscale with a proper filter
  const TILE = '#f9fafb'
  const canvas = { width: WORK, height: WORK, channels: 3 as const, background: TILE }
  if (!logo) return sharp({ create: { ...canvas, background: '#f3f4f6' } }).resize(OUT).png().toBuffer()
  // Smaller than the canvas, so the colour has room to bleed softly into the tile instead of being clipped at the edges.
  const mark = await sharp(logo).resize(Math.round(WORK * 0.82), Math.round(WORK * 0.82), { kernel: 'lanczos3' }).png().toBuffer()
  const placed = await sharp({ create: canvas }).composite([{ input: mark, gravity: 'centre' }]).png().toBuffer()
  const blurred = await sharp(placed).blur(42).modulate({ saturation: 1.6, brightness: 0.97 }).png().toBuffer()
  // A light veil keeps it airy and takes the harshest contrast out, so it reads as a glow and not a smudge.
  const veil = await sharp({ create: { width: WORK, height: WORK, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0.04 } } }).png().toBuffer()
  const veiled = await sharp(blurred).composite([{ input: veil }]).png().toBuffer()
  return sharp(veiled).resize(OUT, OUT, { kernel: 'lanczos3' }).png().toBuffer()
}
