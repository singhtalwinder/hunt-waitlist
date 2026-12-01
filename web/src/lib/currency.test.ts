import { describe, expect, it } from 'vitest'
import { candidateCurrency } from '@/lib/candidate/profile'
import { convertAmount, currencyForCountry, formatSalary } from './currency'

const rates = { USD: 1, GBP: 0.8, EUR: 0.9, INR: 80, JPY: 150 }

describe('currencyForCountry', () => {
  it('maps countries to the currency they use', () => {
    expect(currencyForCountry('GB')).toBe('GBP')
    expect(currencyForCountry('de')).toBe('EUR')
    expect(currencyForCountry('IN')).toBe('INR')
    expect(currencyForCountry('AU')).toBe('AUD')
    expect(currencyForCountry('NG')).toBe('NGN')
    expect(currencyForCountry('BR')).toBe('BRL')
  })
  it('falls back to USD for the unknown', () => {
    expect(currencyForCountry('ZZ')).toBe('USD')
    expect(currencyForCountry(null)).toBe('USD')
  })
})

describe('convertAmount', () => {
  it('goes through USD', () => {
    expect(convertAmount(100, 'USD', 'GBP', rates)).toBeCloseTo(80)
    expect(convertAmount(8000, 'INR', 'GBP', rates)).toBeCloseTo(80)
    expect(convertAmount(100, 'gbp', 'GBP', rates)).toBe(100)
  })
  it('gives null when a currency has no rate', () => {
    expect(convertAmount(100, 'XYZ', 'GBP', rates)).toBeNull()
  })
})

describe('formatSalary', () => {
  it('shows a converted range next to what the job lists', () => {
    expect(formatSalary(100_000, 125_000, 'USD', 'GBP', rates)).toBe('≈ £80k–£100k (listed $100k–$125k)')
  })
  it('shows the listing as is in the same currency, with no target, or with no rate', () => {
    expect(formatSalary(60_000, 80_000, 'GBP', 'GBP', rates)).toBe('£60k–£80k')
    expect(formatSalary(60_000, 80_000, 'GBP', null, rates)).toBe('£60k–£80k')
    expect(formatSalary(60_000, 80_000, 'XYZ', 'GBP', rates)).toBe('XYZ 60k–XYZ 80k')
    expect(formatSalary(null, null, 'USD', 'GBP', rates)).toBeNull()
  })
  it('writes big-unit currencies compactly', () => {
    expect(formatSalary(2_500_000, 3_500_000, 'INR', null, rates)).toBe('₹2.5m–₹3.5m')
  })
})

describe('candidateCurrency', () => {
  it('prefers their choice, then the one country they want to work in, then where they live', () => {
    expect(candidateCurrency({ salaryCurrency: 'CHF', homeCountry: 'GB', workCountries: ['IN'] })).toBe('CHF')
    expect(candidateCurrency({ salaryCurrency: null, homeCountry: 'GB', workCountries: ['IN'] })).toBe('INR')
    expect(candidateCurrency({ salaryCurrency: null, homeCountry: 'GB', workCountries: ['IN', 'US'] })).toBe('GBP')
    expect(candidateCurrency({ salaryCurrency: null, homeCountry: 'OTHER', workCountries: [] })).toBeNull()
  })
})
