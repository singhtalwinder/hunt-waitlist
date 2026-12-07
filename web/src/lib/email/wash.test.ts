import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { blurredLogoPng, faviconUrl, logoSources } from './wash'

describe('logoSources', () => {
  it('uses the stored logo when we have one', () => {
    expect(logoSources({ logo_url: 'https://cdn.example/logo.png', domain: 'acme.com' })).toEqual([
      'https://cdn.example/logo.png',
      faviconUrl('acme.com'),
    ])
  })

  it('falls back to a favicon so a missing logo still becomes a colour wash', () => {
    expect(logoSources({ logo_url: null, domain: 'blankstreet.com', website: 'https://blankstreet.com' })).toEqual([
      faviconUrl('blankstreet.com'),
    ])
  })

  it('also tries the .com twin of a .co host, which is often the public site', () => {
    expect(logoSources({ domain: 'drsquatch.co', website: 'https://drsquatch.co' })).toEqual([
      faviconUrl('drsquatch.co'),
      faviconUrl('drsquatch.com'),
    ])
  })

  it('returns nothing when we have no mark and no host', () => {
    expect(logoSources({})).toEqual([])
    expect(logoSources({ logo_url: null, domain: null, website: null })).toEqual([])
  })
})

describe('blurredLogoPng', () => {
  const pixels = async (png: Buffer) => (await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })).data

  /** A small mark of one colour on a white 96px square, like most uploaded logos. */
  const markOnWhite = (rgb: { r: number; g: number; b: number }, size = 20) =>
    sharp({ create: { width: 96, height: 96, channels: 3, background: '#ffffff' } })
      .composite([{ input: { create: { width: size, height: size, channels: 3, background: rgb } }, gravity: 'centre' }])
      .png()
      .toBuffer()

  it('keeps the logo colour even when the mark is small on a white square', async () => {
    const d = await pixels(await blurredLogoPng(await markOnWhite({ r: 220, g: 30, b: 40 })))
    const mid = (44 * 88 + 44) * 3
    // Red is clearly there in the middle, not washed out to near-white.
    expect(d[mid]).toBeGreaterThan(180)
    expect(d[mid + 1]).toBeLessThan(150)
    expect(d[mid + 2]).toBeLessThan(150)
  })

  it('shows a black logo as a visible grey, not a blank tile', async () => {
    const d = await pixels(await blurredLogoPng(await markOnWhite({ r: 0, g: 0, b: 0 }, 8)))
    const mid = (44 * 88 + 44) * 3
    expect(d[mid]).toBeLessThan(150)
  })

  it('gives a plain grey tile for no logo, and for a logo with nothing drawn', async () => {
    const blank = await sharp({ create: { width: 96, height: 96, channels: 3, background: '#ffffff' } }).png().toBuffer()
    for (const logo of [null, blank]) {
      const png = await blurredLogoPng(logo)
      const meta = await sharp(png).metadata()
      expect([meta.width, meta.height]).toEqual([88, 88])
    }
  })
})
