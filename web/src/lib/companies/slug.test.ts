import { describe, expect, it } from 'vitest'
import { companySlug, domainCandidates } from './slug'

describe('companySlug', () => {
  it.each([
    ['stripe.com', 'stripe'],
    ['www.stripe.com', 'stripe'],
    ['Notion.so', 'notion-so'],
    ['my-co.com', 'my-co'],
    ['foo.co.uk', 'foo-co-uk'],
  ])('%s -> %s', (domain, slug) => {
    expect(companySlug(domain)).toBe(slug)
  })
})

describe('domainCandidates', () => {
  it('always includes the .com form', () => {
    expect(domainCandidates('stripe')).toContain('stripe.com')
  })

  it('round-trips every domain through its slug', () => {
    for (const domain of ['stripe.com', 'notion.so', 'my-co.com', 'foo.co.uk', 'a-b.io']) {
      expect(domainCandidates(companySlug(domain))).toContain(domain)
    }
  })

  it('rejects slugs that could not come from a domain', () => {
    expect(domainCandidates('Stripe')).toEqual([])
    expect(domainCandidates('a/b')).toEqual([])
    expect(domainCandidates('')).toEqual([])
  })
})
