import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'
import { escapeHtml } from './layout'

/**
 * Images for email, sent inline (`cid:` references) rather than hosted: SVG logos don't render in Gmail or Outlook, and a
 * hosted image of a locked listing would be a public URL anyone could open. Each message carries its own pixels.
 */
export interface InlineImage {
  cid: string
  filename: string
  content: Buffer
  contentType: 'image/png'
}

export const asAttachment = (i: InlineImage) => ({ filename: i.filename, content: i.content, contentType: i.contentType, contentId: i.cid })

/** A company logo as a 96px PNG on white, or null when there is none or it can't be fetched. */
export async function logoPng(url: string | null | undefined): Promise<Buffer | null> {
  if (!url) return null
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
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

/** The logo `<img>` for a role, or a letter tile in the company's initial when it has no logo. */
export function logoHtml(cid: string | null, company: string, size = 40): string {
  const box = `width:${size}px;height:${size}px;border-radius:${Math.round(size / 4)}px;border:1px solid #e7e5e4;`
  return cid
    ? `<img src="cid:${cid}" width="${size}" height="${size}" alt="" style="display:block;${box}background:#fff">`
    : `<div style="${box}background:#f5f5f4;color:#78716c;font-size:${Math.round(size * 0.45)}px;font-weight:700;text-align:center;line-height:${size}px">${escapeHtml(company.slice(0, 1).toUpperCase())}</div>`
}

const ROW_WIDTH = 960
const ROW_HEIGHT = 168
/** Gaussian sigma on a 2x image. Words stay roughly the right shape and length, but nothing is legible. */
const BLUR_SIGMA = 13

/**
 * A listing (logo, title, company, location) rendered to pixels and blurred, so a locked role looks real without being
 * readable. The blur is applied to the image itself; no recoverable text is sent.
 */
export async function blurredListingPng(input: { logoPng: Buffer | null; title: string; company: string; location: string | null }): Promise<Buffer> {
  const logo = input.logoPng ? `data:image/png;base64,${input.logoPng.toString('base64')}` : null
  const title = input.title.length > 62 ? `${input.title.slice(0, 60)}…` : input.title
  const res = new ImageResponse(
    (
      <div style={{ width: ROW_WIDTH, height: ROW_HEIGHT, display: 'flex', alignItems: 'center', background: '#ffffff', paddingLeft: 8 }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={96} height={96} style={{ borderRadius: 22, border: '2px solid #d6d3d1' }} alt="" />
        ) : (
          <div style={{ display: 'flex', width: 96, height: 96, borderRadius: 22, background: '#e7e5e4', alignItems: 'center', justifyContent: 'center', fontSize: 44, fontWeight: 700, color: '#78716c' }}>
            {input.company.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', marginLeft: 28, flex: 1 }}>
          <div style={{ display: 'flex', fontSize: 38, fontWeight: 700, color: '#111111', lineHeight: 1.2 }}>{title}</div>
          <div style={{ display: 'flex', fontSize: 30, color: '#57534e', marginTop: 10 }}>
            {input.company}
            {input.location ? ` · ${input.location.slice(0, 40)}` : ''}
          </div>
        </div>
      </div>
    ),
    { width: ROW_WIDTH, height: ROW_HEIGHT },
  )
  const sharpPng = await sharp(Buffer.from(await res.arrayBuffer()))
    .blur(BLUR_SIGMA)
    .png({ compressionLevel: 9 })
    .toBuffer()
  return sharpPng
}

/** HTML for a blurred row image, shown at half its pixel size so it stays sharp on high-density screens. */
export const blurredHtml = (cid: string) => `<img src="cid:${cid}" width="${ROW_WIDTH / 2}" height="${ROW_HEIGHT / 2}" alt="Role hidden until you unlock it" style="display:block;max-width:100%;height:auto;border:0">`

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

/**
 * The Hunt paper-plane wordmark, trimmed of its padding and sized for a 44px-high header (2x). The source is black and
 * orange on opaque white, so a "darken" blend onto the page colour turns the white into the page colour and leaves the
 * artwork alone.
 */
export async function brandMarkPng(page = '#f9fafb'): Promise<Buffer> {
  const file = await readFile(path.join(process.cwd(), 'public', 'hunt-logo-wordmark.png'))
  const trimmed = await sharp(file).trim({ threshold: 20 }).resize({ height: 88 }).png().toBuffer()
  const { width, height } = await sharp(trimmed).metadata()
  return sharp(trimmed)
    .composite([{ input: { create: { width: width!, height: height!, channels: 3, background: page } }, blend: 'darken' }])
    .png()
    .toBuffer()
}
