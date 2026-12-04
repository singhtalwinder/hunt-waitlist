import { describe, expect, it } from 'vitest'
import { CITIES, citiesFromLocation } from './cities'
import { LOCATIONS, getLocation, roleHeading, roundedCount, slugFor } from './index'

describe('citiesFromLocation', () => {
  const cases: [string, string[], string[]][] = [
    // Every real spelling of New York we found in the data lands on one page.
    ['New York', ['US'], ['new-york']],
    ['New York, NY', ['US'], ['new-york']],
    ['New York, NY, United States', ['US'], ['new-york']],
    ['New York, NEW YORK, United States', ['US'], ['new-york']],
    ['New York City', ['US'], ['new-york']],
    ['NYC', ['US'], ['new-york']],
    ['Brooklyn, NY', ['US'], ['new-york']],
    // Several places in one posting.
    ['San Francisco; New York City', ['US'], ['san-francisco', 'new-york']],
    ['San Francisco, CA | New York City, NY', ['US'], ['san-francisco', 'new-york']],
    ['New York; San Francisco', ['US'], ['new-york', 'san-francisco']],
    ['London, UK / Dublin, Ireland', ['GB', 'IE'], ['london', 'dublin']],
    // Metro areas and suburbs belong to the main market.
    ['San Francisco Bay Area', ['US'], ['san-francisco']],
    ['Greater Boston Area', ['US'], ['boston']],
    ['Boulogne-Billancourt, France', ['FR'], ['paris']],
    ['Mountain View, CA', ['US'], ['silicon-valley']],
    ['San Jose, CA', ['US'], ['silicon-valley', 'san-jose']],
    // Accents and alternate spellings.
    ['München, Germany', ['DE'], ['munich']],
    ['Montréal, QC, Canada', ['CA'], ['montreal']],
    ['São Paulo, Brazil', ['BR'], ['sao-paulo']],
    ['Bangalore, India', ['IN'], ['bengaluru']],
    ['Bengaluru', ['IN'], ['bengaluru']],
    ['New York (Hybrid)', ['US'], ['new-york']],
    // Look-alikes must not match.
    ['North Chicago, IL', ['US'], []],
    ['Long Beach, NY', ['US'], []],
    ['Cambridge, UK', ['GB'], ['cambridge-uk']],
    ['Cambridge, MA', ['US'], ['boston']],
    ['Birmingham, AL', ['US'], []],
    ['Birmingham, UK', ['GB'], ['birmingham']],
    ['Washington', ['US'], []],
    ['Washington, DC', ['US'], ['washington-dc']],
    ['Arlington, TX', ['US'], []],
    ['Arlington, VA', ['US'], ['washington-dc']],
    ['Portland, ME', ['US'], []],
    ['Portland, OR', ['US'], ['portland']],
    // Cities outside the US, UK and Europe, in the spellings postings use.
    ['Jakarta, Indonesia', ['ID'], ['jakarta']],
    ['Bangkok, Thailand', ['TH'], ['bangkok']],
    ['Ho Chi Minh City, Vietnam', ['VN'], ['ho-chi-minh-city']],
    ['Saigon', ['VN'], ['ho-chi-minh-city']],
    ['Makati, Metro Manila, Philippines', ['PH'], ['manila']],
    ['Osaka, Japan', ['JP'], ['osaka']],
    ['Busan, South Korea', ['KR'], ['busan']],
    ['Beijing, China', ['CN'], ['beijing']],
    ['Karachi, Pakistan', ['PK'], ['karachi']],
    ['Lagos, Nigeria', ['NG'], ['lagos']],
    ['Nairobi, Kenya', ['KE'], ['nairobi']],
    ['Sandton, South Africa', ['ZA'], ['johannesburg']],
    ['Bogotá, Colombia', ['CO'], ['bogota']],
    ['Buenos Aires, Argentina', ['AR'], ['buenos-aires']],
    ['Istanbul, Türkiye', ['TR'], ['istanbul']],
    ['Cairo, Egypt', ['EG'], ['cairo']],
    // Same name, different country.
    ['Santiago, Spain', ['ES'], []],
    ['Lima, Ohio', ['US'], []],
    ['Waterloo, Belgium', ['BE'], []],
    // Not a city.
    ['Remote', [], []],
    ['United States', ['US'], []],
    ['Hybrid', [], []],
  ]
  it.each(cases)('%s -> %j', (raw, countries, expected) => {
    expect(citiesFromLocation(raw, countries).sort()).toEqual([...expected].sort())
  })

  it('does not match a city in the wrong country', () => {
    expect(citiesFromLocation('Dublin, CA', ['US'])).toEqual([])
    expect(citiesFromLocation('Paris, TX', ['US'])).toEqual([])
  })

  it('still matches when the country is unknown', () => {
    expect(citiesFromLocation('London')).toEqual(['london'])
  })

  it('handles empty input', () => {
    expect(citiesFromLocation(null)).toEqual([])
    expect(citiesFromLocation('')).toEqual([])
  })
})

describe('location registry', () => {
  it('has unique slugs across cities, countries and remote', () => {
    const slugs = LOCATIONS.map((l) => l.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  it('keeps every city slug URL-safe', () => {
    for (const c of CITIES) expect(c.slug).toMatch(/^[a-z]+(-[a-z]+)*$/)
  })

  it('maps database values to page slugs', () => {
    expect(slugFor('city', 'new-york')).toBe('new-york')
    expect(slugFor('city', 'atlantis')).toBeUndefined()
    expect(slugFor('country', 'GB')).toBe('united-kingdom')
    expect(slugFor('country', 'NG')).toBe('nigeria')
    expect(slugFor('country', 'ZZ')).toBeUndefined()
    expect(slugFor('remote', 'remote')).toBe('remote')
  })

  it('writes headings that read naturally', () => {
    expect(roleHeading('Software engineer', getLocation('new-york')!)).toBe('Software engineer jobs in New York')
    expect(roleHeading('Software engineer', getLocation('united-states')!)).toBe('Software engineer jobs in the United States')
    expect(roleHeading('Software engineer', getLocation('remote')!)).toBe('Remote software engineer jobs')
    expect(roleHeading('Tech', getLocation('london')!)).toBe('Tech jobs in London')
  })
})

describe('roundedCount', () => {
  it('rounds down so titles never overstate', () => {
    expect(roundedCount(23)).toBe('20+')
    expect(roundedCount(168)).toBe('160+')
    expect(roundedCount(1486)).toBe('1,400+')
    expect(roundedCount(100)).toBe('100+')
  })
})
