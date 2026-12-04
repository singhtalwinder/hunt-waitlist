import { describe, expect, it } from 'vitest'
import { wikidataCandidates } from './discovery/sources'
import { guessIndustry, industryBoost, industryFromLabel } from './industry'

describe('guessIndustry', () => {
  it('reads healthcare providers from description and job mix', () => {
    expect(guessIndustry({ name: 'Acme Health', description: 'A regional hospital system' })?.industry).toBe('healthcare_providers')
    expect(
      guessIndustry({
        name: 'Acme',
        titles: Array.from({ length: 10 }, () => 'Registered Nurse').concat(['Accountant', 'IT Support']),
      })?.industry,
    ).toBe('healthcare_providers')
  })

  it('prefers banking over software when both signals appear', () => {
    expect(guessIndustry({ name: 'First National Bank', description: 'Retail banking and wealth management' })?.industry).toBe(
      'financial_services',
    )
  })

  it('maps external labels', () => {
    expect(industryFromLabel('pharmaceutical industry')).toBe('pharma_biotech')
    expect(industryFromLabel('retail')).toBe('retail_ecommerce')
  })
})

describe('industryBoost', () => {
  it('boosts under-represented industries and never boosts software', () => {
    const active = { software_internet: 80, healthcare_providers: 1, financial_services: 10 }
    expect(industryBoost('software_internet', active)).toBe(0)
    expect(industryBoost('healthcare_providers', active)).toBeGreaterThan(industryBoost('financial_services', active))
    expect(industryBoost(null, active)).toBe(1)
  })
})

describe('wikidataCandidates', () => {
  it('dedupes by domain and maps the industry label', () => {
    const rows = [
      { name: { value: 'Acme Bank' }, website: { value: 'https://www.acmebank.com' }, industryLabel: { value: 'financial services' } },
      { name: { value: 'Acme Bank' }, website: { value: 'https://acmebank.com/about' }, industryLabel: { value: 'banking' } },
    ]
    const out = wikidataCandidates(rows, 'us')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ domain: 'acmebank.com', from: 'wikidata', region: 'us' })
    expect(out[0].industry).toBe('financial_services')
  })

  it('keeps companies Wikidata has no English name for, naming them from their site', () => {
    const out = wikidataCandidates([{ website: { value: 'https://www.tokyo-gas-works.co.jp/en' } }, { website: { value: 'https://facebook.com/somecafe' } }], 'other')
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ domain: 'tokyo-gas-works.co.jp', name: 'Tokyo Gas Works', region: 'other' })
  })
})
