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

/** True when nothing in the image is meaningfully darker than white: a pale or white mark on a white page. */
async function isBlank(png: Buffer): Promise<boolean> {
  const { channels } = await sharp(png).removeAlpha().stats()
  return channels.every((c) => c.min >= 235)
}

/**
 * A company logo as a 96px PNG on white, or null when there is none or it can't be fetched. A white or very pale mark
 * on a transparent background would vanish on white, so that one is set on a dark ground instead.
 */
export async function logoPng(url: string | null | undefined): Promise<Buffer | null> {
  if (!url) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'follow' })
    if (!res.ok) return null
    const fitted = await sharp(Buffer.from(await res.arrayBuffer()), { density: 300 })
      .resize(96, 96, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 0 } })
      .ensureAlpha()
      .png()
      .toBuffer()
    const onWhite = await sharp(fitted).flatten({ background: '#ffffff' }).png().toBuffer()
    if (!(await isBlank(onWhite))) return onWhite
    const onDark = await sharp(fitted).flatten({ background: '#374151' }).png().toBuffer()
    return (await isBlank(onDark)) ? onWhite : onDark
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

/** Pixels this close to white count as background, whatever the logo's own padding looks like. */
const PAPER = 240

/**
 * A logo blurred to a soft colour wash: enough to hint at the brand, nothing to read. A grey tile when there is no logo.
 *
 * Most logos are dark ink on a white square, and blurring that as it stands averages the ink into the white until the
 * tile is nearly blank. So only the ink is blurred: the logo is cropped to what is drawn, enlarged to fill the tile, and
 * the white is treated as transparent, so the mark's own colour (or grey, for a black logo) is what carries through.
 */
export async function blurredLogoPng(logo: Buffer | null): Promise<Buffer> {
  const OUT = 88 // 2x of the 44px tile
  const WORK = 176 // blur at 2x the output so the falloff is smooth, then downscale with a proper filter
  const SIGMA = 9
  const FILL = Math.round(WORK * 0.78) // room around the mark for the colour to bleed into instead of being clipped
  const tile = { r: 249, g: 250, b: 251 }
  const grey = () => sharp({ create: { width: OUT, height: OUT, channels: 3, background: '#f3f4f6' } }).png().toBuffer()
  if (!logo) return grey()

  const src = await sharp(logo).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width: w, height: h } = src.info
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3
      if (Math.min(src.data[i], src.data[i + 1], src.data[i + 2]) < PAPER) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return grey() // nothing drawn

  // Crop to the ink and scale it up to fill the tile (without distorting it), centred on a transparent-equivalent canvas.
  const crop = await sharp(logo)
    .removeAlpha()
    .extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 })
    .resize(FILL, FILL, { fit: 'inside', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const cw = crop.info.width
  const ch = crop.info.height
  const left = Math.floor((WORK - cw) / 2)
  const top = Math.floor((WORK - ch) / 2)

  // Colour weighted by how much ink there is (premultiplied), and the ink amount on its own, each blurred the same.
  const premult = Buffer.alloc(WORK * WORK * 3)
  const ink = Buffer.alloc(WORK * WORK)
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const i = (y * cw + x) * 3
      const r = crop.data[i]
      const g = crop.data[i + 1]
      const b = crop.data[i + 2]
      // 0 for paper, 1 for anything clearly drawn. A pale colour keeps some weight, so it still shows as a tint.
      const a = Math.max(0, Math.min(1, (255 - Math.min(r, g, b) - 6) / 90))
      const o = (top + y) * WORK + left + x
      ink[o] = Math.round(a * 255)
      premult[o * 3] = Math.round(r * a)
      premult[o * 3 + 1] = Math.round(g * a)
      premult[o * 3 + 2] = Math.round(b * a)
    }
  }
  const soften = (data: Buffer, channels: 1 | 3) =>
    sharp(data, { raw: { width: WORK, height: WORK, channels } })
      .blur(SIGMA)
      .resize(OUT, OUT, { kernel: 'lanczos3' })
      .toColourspace(channels === 1 ? 'b-w' : 'srgb') // a one-channel input would otherwise come back as three
      .raw()
      .toBuffer()
  const [colour, amount] = await Promise.all([soften(premult, 3), soften(ink, 1)])

  // Let the strongest part of the wash be clearly there however thin or pale the logo was, then lay it on the tile.
  let peak = 1
  for (let p = 0; p < amount.length; p++) if (amount[p] > peak) peak = amount[p]
  const gain = Math.min(0.88 / (peak / 255), 6)
  const out = Buffer.alloc(OUT * OUT * 3)
  for (let p = 0; p < OUT * OUT; p++) {
    const a = amount[p] / 255
    const cover = Math.min(0.88, a * gain)
    for (let k = 0; k < 3; k++) {
      const paint = a > 0.001 ? Math.min(255, colour[p * 3 + k] / a) : 255
      out[p * 3 + k] = Math.round((k === 0 ? tile.r : k === 1 ? tile.g : tile.b) * (1 - cover) + paint * cover)
    }
  }
  return sharp(out, { raw: { width: OUT, height: OUT, channels: 3 } }).modulate({ saturation: 1.25 }).png().toBuffer()
}
