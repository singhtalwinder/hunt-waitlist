import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import sharp from 'sharp'
import { escapeHtml } from './layout'

export { blurredLogoPng, logoPng } from './wash'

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
