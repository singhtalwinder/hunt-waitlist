import { describe, expect, it } from 'vitest'
import { defaultPreferences } from '@/lib/candidate/profile'
import { embedFilterFor, jobPassesAnyEmbedFilter, jobPassesEmbedFilter, type EmbedFilter, type FilterableJob } from './embed-filter'

const open: EmbedFilter = { countries: ['GB'], scopes: ['uk', 'eu'], regions: null, workplaces: null, seniorities: null, families: null, employment_types: null, exclude_industries: null }
const filter = (over: Partial<EmbedFilter> = {}): EmbedFilter => ({ ...open, ...over })
const job = (over: Partial<FilterableJob> = {}): FilterableJob => ({
  countries: ['GB'],
  regions: ['europe'],
  workplace: 'onsite',
  remote_scope: null,
  seniority: 'senior',
  role_family: 'finance',
  employment_type: 'full_time',
  industry: null,
  ...over,
})

describe('jobPassesEmbedFilter', () => {
  it('needs the job to reach a country the candidate wants', () => {
    expect(jobPassesEmbedFilter(job(), filter())).toBe(true)
    expect(jobPassesEmbedFilter(job({ countries: ['US'] }), filter())).toBe(false)
  })

  it('lets remote roles through when their scope covers the candidate', () => {
    const remote = (remote_scope: string | null) => job({ countries: [], workplace: 'remote', remote_scope })
    expect(jobPassesEmbedFilter(remote(null), filter())).toBe(true)
    expect(jobPassesEmbedFilter(remote('global'), filter())).toBe(true)
    expect(jobPassesEmbedFilter(remote('eu'), filter())).toBe(true)
    expect(jobPassesEmbedFilter(remote('us'), filter())).toBe(false)
    expect(jobPassesEmbedFilter(job({ countries: [], workplace: 'hybrid', remote_scope: 'global' }), filter())).toBe(false)
  })

  it('keeps a job whose family is unknown, and drops one in a family nobody wants', () => {
    const f = filter({ families: ['finance', 'operations'] })
    expect(jobPassesEmbedFilter(job({ role_family: 'finance' }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ role_family: 'other' }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ role_family: null }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ role_family: 'warehouse' }), f)).toBe(false)
  })

  it('keeps a job with no level, and drops one at a level they did not pick', () => {
    const f = filter({ seniorities: ['senior', 'manager'] })
    expect(jobPassesEmbedFilter(job({ seniority: null }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ seniority: 'manager' }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ seniority: 'intern' }), f)).toBe(false)
  })

  it('treats temporary work as contract work, as the shortlist does', () => {
    const f = filter({ employment_types: ['contract'] })
    expect(jobPassesEmbedFilter(job({ employment_type: 'temporary' }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ employment_type: 'part_time' }), f)).toBe(false)
    expect(jobPassesEmbedFilter(job({ employment_type: null }), f)).toBe(true)
  })

  it('drops a job at an employer in an industry they avoid', () => {
    const f = filter({ exclude_industries: ['healthcare_providers'] })
    expect(jobPassesEmbedFilter(job({ industry: 'healthcare_providers' }), f)).toBe(false)
    expect(jobPassesEmbedFilter(job({ industry: 'retail' }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ industry: null }), f)).toBe(true)
  })

  it('applies workplace and region limits, letting unknown workplaces and global remote through', () => {
    const f = filter({ workplaces: ['remote'], regions: ['asia'] })
    expect(jobPassesEmbedFilter(job({ workplace: 'onsite' }), f)).toBe(false)
    expect(jobPassesEmbedFilter(job({ workplace: 'unknown', regions: ['asia'] }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ workplace: 'remote', remote_scope: 'global', regions: ['europe'] }), f)).toBe(true)
    expect(jobPassesEmbedFilter(job({ workplace: 'remote', regions: ['europe'] }), f)).toBe(false)
  })
})

describe('jobPassesAnyEmbedFilter', () => {
  it('embeds a job one candidate could see, and skips one nobody could', () => {
    const accountant = filter({ families: ['finance'] })
    const nurse = filter({ families: ['healthcare'] })
    expect(jobPassesAnyEmbedFilter(job({ role_family: 'healthcare' }), [accountant, nurse])).toBe(true)
    expect(jobPassesAnyEmbedFilter(job({ role_family: 'warehouse' }), [accountant, nurse])).toBe(false)
  })

  it('embeds nothing when there are no candidates', () => {
    expect(jobPassesAnyEmbedFilter(job(), [])).toBe(false)
  })

  it('does not mix one candidate’s country with another’s field', () => {
    const londonAccountant = filter({ countries: ['GB'], families: ['finance'] })
    const berlinNurse = filter({ countries: ['DE'], families: ['healthcare'] })
    expect(jobPassesAnyEmbedFilter(job({ countries: ['GB'], role_family: 'healthcare' }), [londonAccountant, berlinNurse])).toBe(false)
  })
})

describe('embedFilterFor', () => {
  const prefs = { ...defaultPreferences(), workCountries: ['gb', 'de'], employmentTypes: ['full_time' as const], avoid: [] }

  it('carries the candidate’s countries, the remote scopes that reach them, and the limits matching applies', () => {
    const f = embedFilterFor({ preferences: { workCountries: ['GB', 'DE'] } }, { prefs, families: ['finance'], seniorities: ['senior'] })
    expect(f.countries).toEqual(['GB', 'DE'])
    expect(f.scopes).toEqual(expect.arrayContaining(['uk', 'eu']))
    expect(f.families).toEqual(['finance'])
    expect(f.seniorities).toEqual(['senior'])
    expect(f.employment_types).toEqual(['full_time'])
    expect(f.exclude_industries).toBeNull()
  })

  it('reads an empty list as no limit, not as "match nothing"', () => {
    const f = embedFilterFor({ preferences: { workCountries: ['GB'] } }, { prefs: { ...prefs, employmentTypes: [] }, families: [], seniorities: [] })
    expect(f.families).toBeNull()
    expect(f.seniorities).toBeNull()
    expect(f.employment_types).toBeNull()
  })

  it('falls back to the home country when none were picked', () => {
    const f = embedFilterFor({ preferences: { workCountries: [], homeCountry: 'sg' } }, { prefs, families: [], seniorities: [] })
    expect(f.countries).toEqual(['SG'])
  })
})
