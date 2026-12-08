import { describe, expect, it } from 'vitest'
import { companyCountry, companyMarketRegion, isPlaceholderLocation, parseLocation, regionBoost } from './location'

describe('parseLocation workplace', () => {
  it('believes a listing that says hybrid over a feed that says remote', () => {
    expect(parseLocation('Hybrid - Dublin, Ireland', { workplace: 'remote' }).workplace).toBe('hybrid')
    expect(parseLocation('Remote or hybrid - Dublin', { workplace: 'remote' }).workplace).toBe('remote')
    expect(parseLocation('Dublin, Ireland', { workplace: 'remote' }).workplace).toBe('remote')
  })
})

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
    // Chinese employers list the city or the office, not the country.
    ['Kunming', { countries: ['CN'], regions: ['other'] }],
    ['Spring City 66 - Kunming; Residence', { countries: ['CN'] }],
    ['Chengdu, Sichuan', { countries: ['CN'] }],
    ["Xi'an", { countries: ['CN'] }],
    ['成都', { countries: ['CN'] }],
    ['廣州', { countries: ['CN'] }],
    ['Wan Chai', { countries: ['HK'], regions: ['other'] }],
    ['Tsim Sha Tsui, Kowloon', { countries: ['HK'] }],
    ['Cyberport; Pok Fu Lam', { countries: ['HK'] }],
    ['中環', { countries: ['HK'] }],
    ['Taipei; Hsinchu', { countries: ['TW'] }],
    ['Macau', { countries: ['MO'], regions: ['other'] }],
    ['澳門', { countries: ['MO'] }],
  ]
  describe('remote areas', () => {
    it('reads "Remote - APAC" as those countries, not as open to everyone', () => {
      const p = parseLocation('Remote - APAC')
      expect(p.workplace).toBe('remote')
      expect(p.remoteScope).toBe('other')
      expect(p.regions).toEqual(['other'])
      expect(p.inRegion).toBe(true)
      for (const c of ['SG', 'JP', 'IN', 'AU', 'KR']) expect(p.countries).toContain(c)
      expect(p.countries).not.toContain('US')
    })

    it('keeps a specific area narrower than a broad one', () => {
      const sea = parseLocation('Remote (Southeast Asia)').countries
      expect(sea).toContain('VN')
      expect(sea).not.toContain('JP')
      expect(sea).not.toContain('IN')
      expect(parseLocation('Remote, Asia').countries).toContain('IN')
      expect(parseLocation('Remote, Asia').countries).not.toContain('AU')
    })

    it('covers other parts of the world the same way', () => {
      expect(parseLocation('Remote - LATAM').countries).toEqual(expect.arrayContaining(['BR', 'MX', 'AR']))
      expect(parseLocation('Remote (Middle East & Africa)').countries).toEqual(expect.arrayContaining(['AE', 'NG', 'ZA']))
      expect(parseLocation('Remote - GCC').countries).toEqual(expect.arrayContaining(['AE', 'SA']))
      expect(parseLocation('Remote ANZ').countries.sort()).toEqual(['AU', 'FJ', 'NZ', 'PG'])
    })

    it('does not treat South Africa as all of Africa', () => {
      const p = parseLocation('Remote - South Africa')
      expect(p.countries).toEqual(['ZA'])
    })

    it('reads a time zone as its part of the world', () => {
      expect(parseLocation('Remote (SGT)').countries).toEqual(expect.arrayContaining(['SG', 'JP', 'AU']))
      expect(parseLocation('Remote, AEST hours').countries).toEqual(expect.arrayContaining(['AU', 'NZ']))
    })

    it('still lets "worldwide" win and ignores areas next to an office', () => {
      expect(parseLocation('Remote - Worldwide (APAC friendly)').remoteScope).toBe('global')
      const office = parseLocation('Singapore, APAC HQ')
      expect(office.workplace).toBe('onsite')
      expect(office.countries).toEqual(['SG'])
    })

    it('keeps Europe when a posting names it alongside an area', () => {
      const p = parseLocation('Remote - Europe or APAC')
      expect(p.regions.sort()).toEqual(['eu', 'other'])
    })
  })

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

  it('does not read a place elsewhere as Hong Kong or China', () => {
    expect(parseLocation('Central').countries).toEqual([])
    expect(parseLocation('Aberdeen, Scotland').countries).toEqual(['GB'])
    expect(parseLocation('Aberdeen, SD').countries).toEqual(['US'])
    expect(parseLocation('Jersey City, NJ').countries).toEqual(['US'])
  })

  it('trusts ATS country codes and gives no verdict without any location', () => {
    expect(parseLocation(null, { countryCodes: ['de'] }).regions).toEqual(['eu'])
    expect(parseLocation(null, { countryCodes: ['in'] }).regions).toEqual(['other'])
    expect(parseLocation(null, { countryCodes: ['ZZ'] }).inRegion).toBe(false)
    expect(parseLocation(null).inRegion).toBeNull()
    expect(parseLocation('Remote', { workplace: 'remote', countryCodes: ['US'] }).remoteScope).toBe('us')
  })
})

describe('companyMarketRegion', () => {
  it('uses the stored region, then HQ country, then country', () => {
    expect(companyMarketRegion({ region: 'eu', hq_country: 'US' })).toBe('eu')
    expect(companyMarketRegion({ region: 'unknown', hq_country: 'DE' })).toBe('eu')
    expect(companyMarketRegion({ region: 'unknown', country: 'IN' })).toBe('other')
    expect(companyMarketRegion({ region: 'unknown' })).toBeNull()
  })

  it('reads the HQ country first', () => {
    expect(companyCountry({ hq_country: 'IL', country: 'US' })).toBe('IL')
    expect(companyCountry({ hq_country: null, country: 'IL' })).toBe('IL')
    expect(companyCountry({})).toBeNull()
  })

  it('treats HQ and blank locations as placeholders', () => {
    expect(isPlaceholderLocation('HQ')).toBe(true)
    expect(isPlaceholderLocation('Headquarters')).toBe(true)
    expect(isPlaceholderLocation('')).toBe(true)
    expect(isPlaceholderLocation('Hong Kong')).toBe(false)
  })
})
