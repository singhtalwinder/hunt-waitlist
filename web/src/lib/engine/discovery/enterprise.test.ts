import { describe, expect, it } from 'vitest'
import { eightfoldConfigFrom } from '../ats/eightfold'
import { googleConfigFrom } from '../ats/google'
import { INDUSTRIES } from '../industry'
import { isAtsMethod } from '../types'
import { boardKey } from './sources'
import { ENTERPRISE_EMPLOYERS } from './enterprise'

describe('curated enterprise employers', () => {
  it('lists each company and each source once', () => {
    const domains = ENTERPRISE_EMPLOYERS.map((e) => e.domain)
    expect(new Set(domains).size).toBe(domains.length)
    const keys = ENTERPRISE_EMPLOYERS.map((e) => boardKey(e.recipe))
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('uses real ATS-style sources with settings the extractor accepts', () => {
    for (const e of ENTERPRISE_EMPLOYERS) {
      expect(isAtsMethod(e.recipe.method), e.name).toBe(true)
      expect(e.recipe.atsSlug, e.name).toBeTruthy()
      expect(INDUSTRIES as readonly string[], e.name).toContain(e.industry)
      expect(e.careersUrl, e.name).toMatch(/^https:\/\//)
      if (e.recipe.method === 'eightfold') expect(() => eightfoldConfigFrom(e.recipe.config ?? {}, e.recipe.atsSlug), e.name).not.toThrow()
      if (e.recipe.method === 'google') expect(googleConfigFrom(e.recipe.config ?? {}).companies.length, e.name).toBeGreaterThan(0)
    }
  })

  it('does not include Meta, whose site forbids automated collection', () => {
    expect(ENTERPRISE_EMPLOYERS.some((e) => /meta(careers)?\.com$|facebook/.test(e.domain))).toBe(false)
  })

  it('does not include Starbucks, whose 20,000 jobs cannot be read inside the scrape time limit', () => {
    expect(ENTERPRISE_EMPLOYERS.some((e) => e.domain === 'starbucks.com')).toBe(false)
  })

  it('does not include Uber, whose job search is only reachable through an API its robots.txt disallows', () => {
    expect(ENTERPRISE_EMPLOYERS.some((e) => /^uber\.com$/.test(e.domain))).toBe(false)
  })
})
