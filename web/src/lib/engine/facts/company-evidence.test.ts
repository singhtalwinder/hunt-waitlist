import { describe, expect, it } from 'vitest'
import { aggregateCompanyFacts, applyEvidence, companyFactsPrompt, type RawCompanyFacts } from './company-facts'
import { footerLine, orgFromJsonLd, sizeBandFor, visibleText } from './company-evidence'

const ld = (json: unknown) => `<html><head><script type="application/ld+json">${JSON.stringify(json)}</script></head><body></body></html>`

describe('orgFromJsonLd', () => {
  it('reads founding year, employees, city and country from an Organization', () => {
    const org = orgFromJsonLd(
      ld({ '@type': 'Organization', foundingDate: '2015-03-01', numberOfEmployees: { '@type': 'QuantitativeValue', value: 85 }, address: { '@type': 'PostalAddress', addressLocality: 'Austin', addressCountry: 'US' } }),
      new Date('2026-11-30'),
    )
    expect(org).toEqual({ foundedYear: 2015, employees: 85, city: 'Austin', country: 'US' })
  })

  it('finds the organisation inside an @graph, takes the middle of an employee range, and maps country names', () => {
    const org = orgFromJsonLd(
      ld({ '@graph': [{ '@type': 'WebSite' }, { '@type': ['Corporation'], numberOfEmployees: { minValue: 100, maxValue: 300 }, address: [{ addressLocality: 'Leeds', addressCountry: 'United Kingdom' }] }] }),
    )
    expect(org).toMatchObject({ employees: 200, city: 'Leeds', country: 'GB' })
  })

  it('ignores a founding date in the future, malformed blocks and pages with no organisation', () => {
    expect(orgFromJsonLd(ld({ '@type': 'Organization', foundingDate: '2040' }), new Date('2026-11-30'))).toBeNull()
    expect(orgFromJsonLd('<script type="application/ld+json">{not json</script>')).toBeNull()
    expect(orgFromJsonLd(ld({ '@type': 'WebSite', name: 'x' }))).toBeNull()
  })
})

describe('sizeBandFor', () => {
  it('puts a headcount in its band', () => {
    expect([1, 10, 11, 200, 201, 1000, 1001, 10000, 10001].map(sizeBandFor)).toEqual(['1-10', '1-10', '11-50', '51-200', '201-1000', '201-1000', '1001-10000', '1001-10000', '10000+'])
  })
})

describe('page text', () => {
  const html = '<html><body><nav>Home Pricing</nav><main><h1>Acme</h1><p>We make anvils for roadrunner enthusiasts.</p></main><script>var x=1</script><footer>Links | © 2024 Acme Inc., 100 Main St, Springfield | Terms</footer></body></html>'

  it('keeps body copy and drops navigation and scripts', () => {
    const t = visibleText(html, 500)
    expect(t).toContain('anvils')
    expect(t).not.toContain('Pricing')
    expect(t).not.toContain('var x')
  })

  it('pulls the copyright line from the footer', () => {
    expect(footerLine(html)).toBe('© 2024 Acme Inc., 100 Main St, Springfield')
  })
})

const raw = (over: Partial<RawCompanyFacts> = {}): RawCompanyFacts => ({
  industry: 'software_internet',
  companyType: 'startup',
  sizeBand: '11-50',
  foundedYear: 2019,
  ownership: 'private',
  businessModel: 'b2b',
  hqCountry: 'US',
  hqCity: 'Boston',
  confidence: 'high',
  ...over,
})

describe('applyEvidence', () => {
  const now = new Date('2026-11-30')
  const model = aggregateCompanyFacts([raw(), raw(), raw()], now)

  it("lets the company's own structured data override the model, and trusts several such facts", () => {
    const facts = applyEvidence({ ...model, hq_city: null, facts_confidence: 'low' }, { org: { foundedYear: 2012, employees: 400, city: 'Austin', country: 'US' } }, now)
    expect(facts).toMatchObject({ founded_year: 2012, size_band: '201-1000', hq_city: 'Austin', hq_country: 'US', facts_confidence: 'high' })
  })

  it("keeps the model's city over a neighbourhood from site markup", () => {
    expect(applyEvidence({ ...model, hq_city: 'London' }, { org: { foundedYear: null, employees: null, city: 'Soho', country: 'GB' } }, now).hq_city).toBe('London')
  })

  it('drops a size that is smaller than the number of open roles, and caps confidence', () => {
    const facts = applyEvidence(model, { activeJobs: 120 }, now)
    expect(facts.size_band).toBeNull()
    expect(facts.facts_confidence).toBe('medium')
  })

  it('leaves a plausible size alone', () => {
    expect(applyEvidence(model, { activeJobs: 8 }, now).size_band).toBe('11-50')
  })
})

describe('companyFactsPrompt', () => {
  it('mentions Y Combinator only for companies discovered there', () => {
    expect(companyFactsPrompt({ name: 'A', domain: 'a.com', discoveredFrom: 'yc' })).toContain('Y Combinator')
    expect(companyFactsPrompt({ name: 'A', domain: 'a.com', discoveredFrom: 'seed' })).not.toContain('Y Combinator')
  })

  it('mentions a16z only for companies discovered from that portfolio', () => {
    expect(companyFactsPrompt({ name: 'A', domain: 'a.com', discoveredFrom: 'a16z' })).toContain('Andreessen Horowitz')
    expect(companyFactsPrompt({ name: 'A', domain: 'a.com', discoveredFrom: 'yc' })).not.toContain('Andreessen Horowitz')
  })
})
