import { describe, expect, it } from 'vitest'
import { COUNTRIES, countryFromName, countryLabel } from './countries'

describe('countries', () => {
  it('lists every country once, with the ones people expect', () => {
    expect(COUNTRIES.length).toBeGreaterThanOrEqual(240)
    expect(new Set(COUNTRIES.map((c) => c.id)).size).toBe(COUNTRIES.length)
    for (const code of ['US', 'GB', 'HK', 'IN', 'CN', 'JP', 'KR', 'BR', 'NG', 'ZA', 'AE', 'SG', 'DE', 'NZ']) expect(countryLabel(code)).toBeTruthy()
    expect(countryLabel('US')).toBe('United States')
    expect(countryLabel('GB')).toBe('United Kingdom')
  })
  it('is sorted by name', () => {
    const names = COUNTRIES.map((c) => c.label)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en')))
  })
  it('finds a country by name in a resume location', () => {
    expect(countryFromName('Hong Kong')).toBe('HK')
    expect(countryFromName('Lagos, Nigeria')).toBe('NG')
    expect(countryFromName('Cape Town, South Africa')).toBe('ZA')
    expect(countryFromName('Seoul, South Korea')).toBe('KR')
    expect(countryFromName('Somewhere nice')).toBeNull()
  })
})
