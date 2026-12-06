import { describe, expect, it } from 'vitest'
import { companyWebsite, isPlaceholderDomain } from './identity'

describe('a company known only by its job board', () => {
  it('is told apart by its stand-in domain', () => {
    expect(isPlaceholderDomain('acme.greenhouse.invalid')).toBe(true)
    expect(isPlaceholderDomain(' Acme.Lever.INVALID ')).toBe(true)
    expect(isPlaceholderDomain('acme.com')).toBe(false)
    expect(isPlaceholderDomain('invalid.com')).toBe(false)
    expect(isPlaceholderDomain(null)).toBe(false)
  })

  it('has no website, however the row came to hold one', () => {
    expect(companyWebsite({ domain: 'acme.greenhouse.invalid', website: null })).toBeNull()
    expect(companyWebsite({ domain: 'acme.greenhouse.invalid', website: 'https://acme.greenhouse.invalid' })).toBeNull()
  })

  it('uses a real company\'s own website, or its domain', () => {
    expect(companyWebsite({ domain: 'acme.com', website: 'https://www.acme.com/' })).toBe('https://www.acme.com/')
    expect(companyWebsite({ domain: 'acme.com', website: null })).toBe('https://acme.com')
  })
})
