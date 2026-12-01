import { describe, expect, it } from 'vitest'
import { salaryLabel, toPoolRoles } from './new-roles'
import { countryName, placeLabel, usStateFromLocation } from './places'
import { planSegments, rankRoles, type PoolRole } from './segments'

let n = 0
const r = (over: Partial<PoolRole> = {}): PoolRole => {
  n++
  return {
    title: `Role ${n}`,
    company: `Company ${n}`,
    where: 'Remote',
    salary: null,
    companyId: `c${n}`,
    domain: `company${n}.com`,
    countries: ['US'],
    state: null,
    industry: null,
    ...over,
  }
}
const many = (count: number, over: Partial<PoolRole> = {}) => Array.from({ length: count }, () => r(over))

describe('usStateFromLocation', () => {
  it.each([
    ['Austin, TX, United States', ['US'], 'TX'],
    ['New York', ['US'], 'NY'],
    ['Austin, Texas', ['US'], 'TX'],
    ['San Francisco, CA', ['US'], 'CA'],
    ['Austin TX', ['US'], 'TX'],
    ['California', ['US'], 'CA'],
    ['Washington, DC', ['US'], 'DC'],
    ['Boston, MA; New York, NY', ['US'], 'MA'],
    ['Austin, TX', [], 'TX'],
  ])('%s -> %s', (raw, countries, expected) => {
    expect(usStateFromLocation(raw, countries)).toBe(expected)
  })
  it.each([
    ['London, United Kingdom', ['GB']],
    ['Medellin, CO', ['CO']], // Colombia, not Colorado
    ['Toronto, ON', ['CA']],
    ['Remote', ['US']],
    ['Austin, tx', ['US']],
    ['', ['US']],
  ])('%s is not a US state', (raw, countries) => {
    expect(usStateFromLocation(raw, countries)).toBeNull()
  })
  it('handles null', () => expect(usStateFromLocation(null)).toBeNull())
})

describe('placeLabel', () => {
  it('uses Remote for remote jobs', () => expect(placeLabel('Austin, TX', ['US'], 'remote')).toBe('Remote'))
  it('drops a trailing country', () => {
    expect(placeLabel('Austin, TX, United States', ['US'], 'onsite')).toBe('Austin, TX')
    expect(placeLabel('London, United Kingdom', ['GB'], 'hybrid')).toBe('London')
  })
  it('uses the first of several locations', () => expect(placeLabel('Berlin; Paris', ['DE'], 'onsite')).toBe('Berlin'))
  it('falls back to the country name', () => {
    expect(placeLabel('', ['DE'], 'unknown')).toBe('Germany')
    expect(placeLabel('United States', ['US'], 'unknown')).toBe('United States')
    expect(placeLabel(null, [], null)).toBe('')
  })
  it('shortens US states and drops repeated or country regions', () => {
    expect(placeLabel('Denver, Colorado', ['US'], 'onsite')).toBe('Denver, CO')
    expect(placeLabel('Santa Clara, California', ['US'], 'onsite')).toBe('Santa Clara, CA')
    expect(placeLabel('New York, New York', ['US'], 'onsite')).toBe('New York')
    expect(placeLabel('Jersey City, New Jersey', [], 'onsite')).toBe('Jersey City, NJ')
    expect(placeLabel('Perth, Western Australia', ['AU'], 'onsite')).toBe('Perth, Western Australia')
    expect(placeLabel('Vienna, Vienna', ['AT'], 'onsite')).toBe('Vienna')
    expect(placeLabel('Barcelona, Spain', ['ES'], 'onsite')).toBe('Barcelona')
  })
  it('clips very long places', () => expect(placeLabel('A'.repeat(80), ['US'], 'onsite').length).toBeLessThanOrEqual(28))
  it('names countries', () => expect(countryName('GB')).toBe('United Kingdom'))
})

describe('salaryLabel', () => {
  it('formats a range in its own currency', () => {
    expect(salaryLabel(120_000, 150_000, 'USD')).toBe('$120k–$150k')
    expect(salaryLabel(80_000, 100_000, 'GBP')).toBe('£80k–£100k')
    expect(salaryLabel(null, 90_000, 'EUR')).toBe('€90k')
  })
  it('leaves out missing, unknown-currency, hourly and absurd values', () => {
    expect(salaryLabel(null, null, 'USD')).toBeNull()
    expect(salaryLabel(120_000, 150_000, null)).toBeNull()
    expect(salaryLabel(45, 60, 'USD')).toBeNull()
    expect(salaryLabel(5_000, 150_000, 'USD')).toBeNull()
    expect(salaryLabel(1, 99_000_000_000, 'USD')).toBeNull()
  })
})

describe('rankRoles', () => {
  it('puts salaried roles first, then well-known employers, one per company', () => {
    const out = rankRoles([
      r({ domain: 'unknown.com', companyId: 'u' }),
      r({ domain: 'stripe.com', companyId: 's' }),
      r({ domain: 'obscure.com', companyId: 'o', salary: '$100k' }),
      r({ domain: 'stripe.com', companyId: 's', salary: '$200k' }),
    ])
    expect(out.map((x) => x.companyId)).toEqual(['s', 'o', 'u'])
    expect(out[0].salary).toBe('$200k')
  })
})

describe('planSegments', () => {
  it('returns nothing when the hour has too few employers', () => {
    expect(planSegments(many(3), 3, false)).toEqual([])
  })

  it('offers the overall draft first, using the exact total', () => {
    const [all] = planSegments(many(30), 875, false)
    expect(all.kind).toBe('all')
    expect(all.count).toBe(875)
    expect(all.roles).toHaveLength(10)
  })

  it('adds the two biggest countries, only those with enough employers', () => {
    const pool = [...many(12, { countries: ['US'] }), ...many(8, { countries: ['DE'] }), ...many(6, { countries: ['FR'] }), ...many(2, { countries: ['JP'] })]
    const countries = planSegments(pool, 28, false).filter((s) => s.kind === 'country')
    expect(countries.map((s) => s.label)).toEqual(['United States', 'Germany'])
  })

  it('builds US state segments and ignores unreadable states', () => {
    const pool = [...many(7, { state: 'CA' }), ...many(6, { state: 'TX' }), ...many(5, { state: 'NY' }), ...many(10, { state: null })]
    const states = planSegments(pool, 28, false).filter((s) => s.kind === 'state')
    expect(states.map((s) => s.label)).toEqual(['California', 'Texas'])
    expect(states[0].count).toBe(7)
  })

  it('builds industry segments, skipping unknown, other and staffing', () => {
    const pool = [
      ...many(9, { industry: 'financial_services' }),
      ...many(7, { industry: 'pharma_biotech' }),
      ...many(20, { industry: 'other' }),
      ...many(20, { industry: 'staffing' }),
      ...many(20, { industry: null }),
    ]
    const industries = planSegments(pool, 76, false).filter((s) => s.kind === 'industry')
    expect(industries.map((s) => s.label)).toEqual(['Financial Services', 'Pharma & Biotech'])
  })

  it('counts distinct employers, not roles, when ranking groups', () => {
    const one = Array.from({ length: 30 }, () => r({ countries: ['FR'], companyId: 'same' }))
    const pool = [...one, ...many(6, { countries: ['DE'] })]
    const countries = planSegments(pool, 36, false).filter((s) => s.kind === 'country')
    expect(countries.map((s) => s.label)).toEqual(['Germany'])
  })

  it('marks segment counts approximate when the pool is partial, but not the exact overall count', () => {
    const segs = planSegments(many(12, { countries: ['US'] }), 5000, true)
    expect(segs.find((s) => s.kind === 'all')!.approximate).toBe(false)
    expect(segs.find((s) => s.kind === 'country')!.approximate).toBe(true)
  })

  it('shows different employers in later drafts when the hour has enough', () => {
    const pool = many(40, { countries: ['US'], state: 'CA' })
    const segs = planSegments(pool, 40, false)
    const names = (i: number) => segs[i].roles.map((x) => x.company)
    expect(segs.map((s) => s.kind)).toEqual(['all', 'country', 'state'])
    const all = new Set([...names(0), ...names(1), ...names(2)])
    expect(all.size).toBe(30)
  })

  it('reuses employers only when a segment cannot otherwise reach the minimum', () => {
    const pool = [...many(10, { countries: ['US'], state: 'CA' }), ...many(0)]
    const segs = planSegments(pool, 10, false)
    expect(segs.find((s) => s.kind === 'state')?.roles).toHaveLength(10)
  })

  it('lists salaried roles first within a segment', () => {
    const pool = [...many(11, { countries: ['US'] }), r({ countries: ['US'], salary: '$150k–$200k' })]
    const [all] = planSegments(pool, 12, false)
    expect(all.roles[0].salary).toBe('$150k–$200k')
  })
})

describe('toPoolRoles', () => {
  const now = Date.parse('2026-12-01T12:00:00Z')
  const company = { id: 'c1', name: ' Acme ', domain: 'acme.com', status: 'active', industry: 'software_internet' }
  const job = {
    title: 'Engineer',
    location_raw: 'Austin, TX, United States',
    countries: ['US'],
    workplace: 'onsite',
    posted_at: null as string | null,
    first_seen_at: '2026-12-01T11:30:00Z',
    company_id: 'c1',
    salary_min: 120_000,
    salary_max: 150_000,
    salary_currency: 'USD',
  }
  const run = (j: Partial<typeof job>, c: Partial<typeof company> = {}) =>
    toPoolRoles([{ ...job, ...j }], new Map([['c1', { ...company, ...c }]]), now)

  it('maps a job to a pool role with place, state, salary and industry', () => {
    expect(run({})[0]).toMatchObject({ company: 'Acme', where: 'Austin, TX', state: 'TX', salary: '$120k–$150k', industry: 'software_internet' })
  })
  it('drops recruiters, staffing, inactive companies, stale, future and overlong-title jobs', () => {
    expect(run({}, { industry: 'staffing' })).toEqual([])
    expect(run({}, { name: 'Acme Recruitment' })).toEqual([])
    expect(run({}, { status: 'paused' })).toEqual([])
    expect(run({ posted_at: '2026-11-01T00:00:00Z' })).toEqual([])
    expect(run({ first_seen_at: '2026-12-02T00:00:00Z' })).toEqual([])
    expect(run({ title: 'x'.repeat(91) })).toEqual([])
  })
  it('drops jobs whose company was not found', () => {
    expect(toPoolRoles([job], new Map(), now)).toEqual([])
  })
})
