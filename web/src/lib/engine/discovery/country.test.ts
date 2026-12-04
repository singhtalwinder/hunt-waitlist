import { describe, expect, it } from 'vitest'
import { countryFromDomain, demandBoost, demandedCountries, type MarketDemand } from './country'
import { wikidataCandidates, wikidataKindQuery, wikidataQuery } from './sources'

describe('countryFromDomain', () => {
  it('reads the country from a country-code domain, including second-level ones', () => {
    expect(countryFromDomain('acme.co.jp')).toBe('JP')
    expect(countryFromDomain('acme.com.sg')).toBe('SG')
    expect(countryFromDomain('acme.co.uk')).toBe('GB')
    expect(countryFromDomain('naver.kr')).toBe('KR')
    expect(countryFromDomain('acme.in')).toBe('IN')
    expect(countryFromDomain('www.acme.de')).toBe('DE')
  })

  it('says nothing for generic and brand endings', () => {
    for (const d of ['acme.com', 'acme.io', 'acme.ai', 'acme.co', 'acme.me', 'acme.tv', 'acme.eu', 'acme.org', 'localhost', '', null]) {
      expect(countryFromDomain(d)).toBeNull()
    }
  })
})

describe('demand-driven evaluation priority', () => {
  const m = (entries: [string, MarketDemand][]) => new Map(entries)
  const markets = m([
    ['SG', { demand: 3, companies: 8 }],
    ['JP', { demand: 40, companies: 12 }],
    ['IN', { demand: 20, companies: 150 }],
    ['DE', { demand: 15, companies: 900 }],
    ['KR', { demand: 0, companies: 0 }],
  ])

  it('boosts a country people picked where few employers have roles, most when many are waiting', () => {
    expect(demandBoost('SG', markets)).toBe(3)
    expect(demandBoost('JP', markets)).toBe(4)
    expect(demandBoost('IN', markets)).toBe(2)
  })

  it('does not boost a well-covered country, an unwanted one, or an unplaced company', () => {
    expect(demandBoost('DE', markets)).toBe(0)
    expect(demandBoost('KR', markets)).toBe(0)
    expect(demandBoost('BR', markets)).toBe(0)
    expect(demandBoost(null, markets)).toBe(0)
  })

  it('is case-insensitive', () => {
    expect(demandBoost('jp', markets)).toBe(4)
  })

  it('lists the wanted countries that are thin, most wanted first', () => {
    expect(demandedCountries(markets)).toEqual(['JP', 'IN', 'SG'])
  })
})

describe('Wikidata country', () => {
  it('asks for the ISO code of each company\'s country', () => {
    expect(wikidataQuery(['Q668'], 50, null)).toContain('?country wdt:P297 ?iso')
    expect(wikidataKindQuery(['Q668'], 'Q4830453', 0)).toContain('?country wdt:P297 ?iso')
    expect(wikidataQuery(['Q668'], 50, null)).toMatch(/SELECT[^\n]*\?iso/)
  })

  it('carries the country onto the candidate, and ignores anything that is not a two-letter code', () => {
    const rows = [
      { name: { value: 'Acme KK' }, website: { value: 'https://acme.co.jp' }, iso: { value: 'JP' } },
      { name: { value: 'Odd Ltd' }, website: { value: 'https://odd-company.org' }, iso: { value: 'not-a-code' } },
      { name: { value: 'No Country' }, website: { value: 'https://nocountry.net' } },
    ]
    const out = wikidataCandidates(rows, 'other')
    expect(out.find((c) => c.domain === 'acme.co.jp')?.country).toBe('JP')
    expect(out.find((c) => c.domain === 'odd-company.org')?.country).toBeUndefined()
    expect(out.find((c) => c.domain === 'nocountry.net')?.country).toBeUndefined()
  })
})
