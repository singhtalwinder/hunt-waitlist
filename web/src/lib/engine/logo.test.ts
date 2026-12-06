import { describe, expect, it } from 'vitest'
import { altNamesOtherBrand, commonsThumbUrl, inspectImage, isPublicHttpUrl, itunesArtworkUrl, logoCandidates, logoDevDownloadUrl, rotatingSlice, wikidataWebsiteValues } from './logo'

describe('logoDevDownloadUrl', () => {
  const answer = (data: Record<string, unknown>) => ({ data: { status: 'ready', url: 'https://img.logo.dev/assets/SEALED', source: { width: 512, height: 512, is_vector: false }, ...data } })

  it('asks for a 256px png of a ready logo', () => {
    const url = new URL(logoDevDownloadUrl(answer({}))!)
    expect(url.origin + url.pathname).toBe('https://img.logo.dev/assets/SEALED')
    expect(url.searchParams.get('format')).toBe('png')
    expect(url.searchParams.get('size')).toBe('256')
  })

  it('takes a vector logo whatever size it reports', () => {
    expect(logoDevDownloadUrl(answer({ source: { width: 20, height: 20, is_vector: true } }))).not.toBeNull()
  })

  it('skips a brand that is not ready or has no download address', () => {
    expect(logoDevDownloadUrl(answer({ status: 'not_indexed' }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ status: 'not_found' }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ url: undefined }))).toBeNull()
    expect(logoDevDownloadUrl(null)).toBeNull()
    expect(logoDevDownloadUrl({})).toBeNull()
  })

  it('skips a source image that is too small or too wide', () => {
    expect(logoDevDownloadUrl(answer({ source: { width: 48, height: 48, is_vector: false } }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ source: { width: 900, height: 200, is_vector: false } }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ source: { width: 600, height: 300, is_vector: false, has_transparency: true } }))).not.toBeNull()
  })

  it('skips an opaque, non-square image: a screenshot or banner, not a logo', () => {
    expect(logoDevDownloadUrl(answer({ source: { width: 1280, height: 800, is_vector: false, has_transparency: false } }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ source: { width: 200, height: 200, is_vector: false, has_transparency: false } }))).not.toBeNull()
  })

  it('only follows an address on Logo.dev image host', () => {
    expect(logoDevDownloadUrl(answer({ url: 'https://evil.example/x.png' }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ url: 'http://img.logo.dev/assets/x' }))).toBeNull()
    expect(logoDevDownloadUrl(answer({ url: 'not a url' }))).toBeNull()
  })
})

function png(w: number, h: number, size = 400): Uint8Array {
  const b = new Uint8Array(size)
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const v = new DataView(b.buffer)
  v.setUint32(16, w)
  v.setUint32(20, h)
  return b
}
const text = (s: string) => new TextEncoder().encode(s.padEnd(300, ' '))

describe('isPublicHttpUrl', () => {
  it('allows public hosts and blocks internal ones', () => {
    expect(isPublicHttpUrl(new URL('https://stripe.com/x.png'))).toBe(true)
    for (const u of ['http://localhost/x', 'http://127.0.0.1/x', 'http://10.0.0.5/x', 'http://192.168.1.1/x', 'http://172.20.0.1/x', 'http://169.254.169.254/x', 'http://[::1]/x', 'ftp://example.com/x', 'http://svc.internal/x']) {
      expect(isPublicHttpUrl(new URL(u)), u).toBe(false)
    }
  })
})

describe('logoCandidates', () => {
  const html = `<head>
    <link rel="icon" href="/favicon-16.png" sizes="16x16">
    <link rel="icon" type="image/svg+xml" href="/logo.svg">
    <link rel="apple-touch-icon" sizes="180x180" href="/apple-180.png">
    <link rel="shortcut icon" href="/favicon.ico">
    <link rel="icon" href="http://127.0.0.1/evil.png">
  </head>`
  it('ranks apple-touch-icon, then svg, then favicons, and drops ico and private hosts', () => {
    const urls = logoCandidates(html, 'https://acme.com/')
    expect(urls[0]).toBe('https://acme.com/apple-180.png')
    expect(urls[1]).toBe('https://acme.com/logo.svg')
    expect(urls).toContain('https://acme.com/favicon-16.png')
    expect(urls.some((u) => u.endsWith('.ico') || u.includes('127.0.0.1'))).toBe(false)
  })
})

function jpeg(w: number, h: number): Uint8Array {
  // SOI, then SOF0 segment: marker, length 17, precision 8, height, width, 3 components
  const b = new Uint8Array(400)
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03])
  return b
}

describe('logoCandidates (more sources)', () => {
  const html = `<head>
    <script type="application/ld+json">{"@type":"Organization","logo":{"@type":"ImageObject","url":"https://cdn.acme.com/logo.svg"}}</script>
    </head><body><header>
      <img src="/img/logo-white.svg" alt="Acme">
      <img src="/img/header-logo.png" alt="Acme logo">
    </header></body>`
  it('uses schema.org logo and header logo, skips white variants', () => {
    const urls = logoCandidates(html, 'https://acme.com/')
    expect(urls[0]).toBe('https://cdn.acme.com/logo.svg')
    expect(urls).toContain('https://acme.com/img/header-logo.png')
    expect(urls.some((u) => u.includes('white'))).toBe(false)
  })

  it('keeps the header mark and skips a customer logo strip (Disney on Teikametrics)', () => {
    const html = `<header><a href="/"><img src="/wp-content/uploads/Teikametrics-logo.svg" alt=""></a></header>
      <div class="infinite-scroll-wrapper"><div class="scroll-content msh-logos">
        <img src="/wp-content/uploads/brand-Disney.svg" alt="Disney">
        <img src="/wp-content/uploads/brand-NVIDIA.svg" alt="NVIDIA">
        <img src="/wp-content/uploads/brand-Dickies.svg" alt="Dickies">
      </div></div>`
    const urls = logoCandidates(html, 'https://www.teikametrics.com/', 'Teikametrics')
    expect(urls).toContain('https://www.teikametrics.com/wp-content/uploads/Teikametrics-logo.svg')
    expect(urls.some((u) => /disney|nvidia|dickies/i.test(u))).toBe(false)
  })

  it('skips a single image whose alt names a different company', () => {
    const html = `<div class="logo"><img src="/img/disney.svg" alt="Disney"></div>`
    const urls = logoCandidates(html, 'https://teikametrics.com/', 'Teikametrics')
    expect(urls.some((u) => u.includes('disney'))).toBe(false)
  })
})

describe('altNamesOtherBrand', () => {
  it('treats a client name as someone else, and the company name or a generic alt as not', () => {
    expect(altNamesOtherBrand('Disney', 'Teikametrics', 'teikametrics.com')).toBe(true)
    expect(altNamesOtherBrand('Teikametrics', 'Teikametrics', 'teikametrics.com')).toBe(false)
    expect(altNamesOtherBrand('Teika', 'Teikametrics', 'teikametrics.com')).toBe(false)
    expect(altNamesOtherBrand('logo', 'Teikametrics', 'teikametrics.com')).toBe(false)
    expect(altNamesOtherBrand('', 'Teikametrics', 'teikametrics.com')).toBe(false)
  })
})

describe('inspectImage', () => {
  it('reports pixel size, treating svg as vector', () => {
    expect(inspectImage(png(180, 120))?.size).toBe(120)
    expect(inspectImage(text('<svg viewBox="0 0 100 100"><path d="M0 0"/></svg>'))?.size).toBeGreaterThan(1000)
  })
  it('reads jpeg dimensions and applies the minimum size', () => {
    expect(inspectImage(jpeg(32, 32))).toBeNull()
    expect(inspectImage(jpeg(32, 32), 32)?.kind).toBe('jpeg')
    expect(inspectImage(jpeg(128, 128))?.kind).toBe('jpeg')
  })
  it('accepts a square png and rejects tiny or banner-shaped ones', () => {
    expect(inspectImage(png(180, 180))?.kind).toBe('png')
    expect(inspectImage(png(16, 16))).toBeNull()
    expect(inspectImage(png(600, 100))).toBeNull()
  })
  it('takes a wider image only when asked to, as for a logo the company uploaded itself', () => {
    expect(inspectImage(png(300, 100))).toBeNull()
    expect(inspectImage(png(300, 100), 64, 3)?.kind).toBe('png')
    expect(inspectImage(png(600, 100), 64, 3)).toBeNull()
    expect(inspectImage(text('<svg viewBox="0 0 250 100"><path d="M0 0"/></svg>'), 64, 3)?.kind).toBe('svg')
    expect(inspectImage(text('<svg viewBox="0 0 250 100"><path d="M0 0"/></svg>'))).toBeNull()
  })
  it('accepts clean svg and rejects scripted or wide svg', () => {
    expect(inspectImage(text('<svg viewBox="0 0 100 100"><path d="M0 0"/></svg>'))?.kind).toBe('svg')
    expect(inspectImage(text('<svg viewBox="0 0 100 100"><script>alert(1)</script></svg>'))).toBeNull()
    expect(inspectImage(text('<svg viewBox="0 0 400 40"><path d="M0 0"/></svg>'))).toBeNull()
  })
  it('rejects html and empty bodies', () => {
    expect(inspectImage(text('<html><body>not found</body></html>'))).toBeNull()
    expect(inspectImage(new Uint8Array(10))).toBeNull()
  })
})

describe('itunesArtworkUrl', () => {
  const dash = { sellerUrl: 'https://www.doordash.com', artworkUrl512: 'https://is1.mzstatic.com/dash-512.jpg' }
  it('keeps artwork only when the seller site is this company', () => {
    expect(itunesArtworkUrl([dash], 'doordash.com')).toBe(dash.artworkUrl512)
    expect(itunesArtworkUrl([{ ...dash, sellerUrl: 'http://doordash.com' }], 'doordash.com')).toBe(dash.artworkUrl512)
    expect(itunesArtworkUrl([dash, { sellerUrl: 'https://uber.com', artworkUrl512: 'https://is1.mzstatic.com/uber.jpg' }], 'doordash.com')).toBe(dash.artworkUrl512)
  })
  it('ignores apps with no seller site or a different brand', () => {
    expect(itunesArtworkUrl([{ artworkUrl512: dash.artworkUrl512 }], 'doordash.com')).toBeNull()
    expect(itunesArtworkUrl([{ sellerUrl: 'https://uber.com', artworkUrl512: 'https://is1.mzstatic.com/uber.jpg' }], 'doordash.com')).toBeNull()
  })
})

describe('wikidata helpers', () => {
  it('asks for www and bare official websites', () => {
    const urls = wikidataWebsiteValues('doordash.com', 'https://www.doordash.com')
    expect(urls).toContain('https://doordash.com/')
    expect(urls).toContain('https://www.doordash.com/')
    expect(urls).toHaveLength(4)
  })
  it('requests a 512px commons thumb so wordmarks are measured as bitmaps', () => {
    expect(commonsThumbUrl('http://commons.wikimedia.org/wiki/Special:FilePath/DoorDash%20Logo.svg')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/DoorDash%20Logo.svg?width=512',
    )
  })
})

describe('rotatingSlice', () => {
  it('walks a longer list in windows and wraps', () => {
    const items = [0, 1, 2, 3, 4, 5, 6]
    expect(rotatingSlice(items, 3, 0)).toEqual([0, 1, 2])
    expect(rotatingSlice(items, 3, 1)).toEqual([3, 4, 5])
    expect(rotatingSlice(items, 3, 2)).toEqual([6, 0, 1])
  })
  it('returns everything when the list is short', () => {
    expect(rotatingSlice([1, 2], 5, 4)).toEqual([1, 2])
    expect(rotatingSlice([], 5, 0)).toEqual([])
  })
})
