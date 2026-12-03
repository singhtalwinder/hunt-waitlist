import { describe, expect, it } from 'vitest'
import { faviconUrl, logoSources } from './wash'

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
