import { describe, expect, it } from 'vitest'
import { MIN_COMPANY_ROLES, companyPageSlug } from './eligibility'

const co = (over: Partial<Parameters<typeof companyPageSlug>[0]> = {}) => ({
  name: 'Stripe',
  domain: 'stripe.com',
  status: 'active',
  active_job_count: 40,
  ...over,
})

describe('companyPageSlug', () => {
  it('gives an active company with enough roles its slug', () => {
    expect(companyPageSlug(co())).toBe('stripe')
    expect(companyPageSlug(co({ name: 'Notion', domain: 'notion.so' }))).toBe('notion-so')
  })

  it('needs the minimum number of open roles', () => {
    expect(companyPageSlug(co({ active_job_count: MIN_COMPANY_ROLES }))).toBe('stripe')
    expect(companyPageSlug(co({ active_job_count: MIN_COMPANY_ROLES - 1 }))).toBeNull()
  })

  it('needs an active company', () => {
    for (const status of ['candidate', 'paused', 'rejected']) expect(companyPageSlug(co({ status }))).toBeNull()
  })

  it('gives a company known only by its job board no page', () => {
    expect(companyPageSlug(co({ name: 'Acme Corp', domain: 'acme-corp.lever.invalid' }))).toBeNull()
  })

  it('never gives a recruitment firm a page', () => {
    expect(companyPageSlug(co({ name: 'Acme Staffing', domain: 'acmestaffing.com' }))).toBeNull()
  })

  it('has no page for a domain that cannot be rebuilt from its slug', () => {
    expect(companyPageSlug(co({ domain: 'www.stripe.com' }))).toBeNull()
    expect(companyPageSlug(co({ domain: 'under_score.com' }))).toBeNull()
  })
})
