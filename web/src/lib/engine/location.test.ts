import { describe, expect, it } from 'vitest'
import { parseLocation, regionBoost } from './location'

describe('parseLocation', () => {
  const cases: [string, Partial<ReturnType<typeof parseLocation>>][] = [
    ['San Francisco, CA', { countries: ['US'], regions: ['us'], workplace: 'onsite', inRegion: true }],
    ['Austin, TX', { regions: ['us'] }],
    ['London, United Kingdom', { countries: ['GB'], regions: ['uk'] }],
    ['London · Hybrid', { regions: ['uk'], workplace: 'hybrid' }],
    ['Berlin, Germany', { regions: ['eu'] }],
    ['Remote - US', { workplace: 'remote', remoteScope: 'us', regions: ['us'], inRegion: true }],
    ['Remote (EMEA)', { remoteScope: 'eu', regions: ['eu'] }],
    ['Remote, Europe', { remoteScope: 'eu' }],
    ['Remote', { remoteScope: 'global', inRegion: true }],
    ['Anywhere in the world', { remoteScope: 'global' }],
    ['Bengaluru, India', { countries: ['IN'], regions: ['other'], inRegion: true }],
    ['Toronto, ON, Canada', { countries: ['CA'], regions: ['other'], inRegion: true }],
    ['Remote - Canada', { remoteScope: 'other', regions: ['other'], inRegion: true }],
    ['Lagos, Nigeria', { countries: ['NG'], regions: ['other'], inRegion: true }],
    ['Ho Chi Minh City, Vietnam', { countries: ['VN'], regions: ['other'] }],
    ['Albuquerque, New Mexico', { countries: ['US'], regions: ['us'] }],
    ['Mexico City', { countries: ['MX'], regions: ['other'] }],
    ['Dubai · Hybrid', { countries: ['AE'], workplace: 'hybrid', regions: ['other'] }],
    ['New York, NY; London, UK', { regions: ['us', 'uk'] }],
    ['Amsterdam or Remote (Netherlands)', { regions: ['eu'], remoteScope: 'eu' }],
    ['Vancouver, BC', { countries: ['CA'], inRegion: true }],
    ['London, UK; Singapore', { countries: ['GB', 'SG'], regions: ['uk', 'other'] }],
    ['München, Deutschland', { countries: ['DE'], regions: ['eu'] }],
    ['Wien, Österreich', { countries: ['AT'], regions: ['eu'] }],
    ['東京', { countries: ['JP'], regions: ['other'] }],
    ['台北', { countries: ['TW'], regions: ['other'] }],
  ]
  for (const [input, expected] of cases) {
    it(input, () => {
      const parsed = parseLocation(input)
      for (const [key, value] of Object.entries(expected)) {
        const actual = parsed[key as keyof typeof parsed]
        if (Array.isArray(value)) expect([...(actual as string[])].sort()).toEqual([...value].sort())
        else expect(actual).toEqual(value)
      }
    })
  }

  it('boosts Europe and Asia when they are a small share of the index, never the US', () => {
    const active = { us: 3000, eu: 400, other: 400, uk: 330, unknown: 650 }
    expect(regionBoost('us', active)).toBe(0)
    expect(regionBoost('uk', active)).toBe(0)
    expect(regionBoost('unknown', active)).toBe(0)
    expect(regionBoost('eu', active)).toBe(4)
    expect(regionBoost('other', active)).toBe(4)
    expect(regionBoost('eu', { us: 50, eu: 40, other: 30 })).toBe(0)
  })

  it('trusts ATS country codes and gives no verdict without any location', () => {
    expect(parseLocation(null, { countryCodes: ['de'] }).regions).toEqual(['eu'])
    expect(parseLocation(null, { countryCodes: ['in'] }).regions).toEqual(['other'])
    expect(parseLocation(null, { countryCodes: ['ZZ'] }).inRegion).toBe(false)
    expect(parseLocation(null).inRegion).toBeNull()
    expect(parseLocation('Remote', { workplace: 'remote', countryCodes: ['US'] }).remoteScope).toBe('us')
  })
})
