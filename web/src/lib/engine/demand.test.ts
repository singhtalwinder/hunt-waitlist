import { describe, expect, it } from 'vitest'
import { demandFromPreferences, jobReaches, reachFilter, wantedCountries } from './demand'
import { scrapeIntervalHours } from './health'

describe('wantedCountries', () => {
  it('uses the countries someone picked, else their home country, else none', () => {
    expect(wantedCountries({ workCountries: ['us', 'GB'] })).toEqual(['US', 'GB'])
    expect(wantedCountries({ workCountries: [], homeCountry: 'sg' })).toEqual(['SG'])
    expect(wantedCountries({ workCountries: [], homeCountry: 'OTHER' })).toEqual([])
    expect(wantedCountries(null)).toEqual([])
  })
})

describe('demandFromPreferences', () => {
  it('counts the people who want each country', () => {
    const demand = demandFromPreferences([{ preferences: { workCountries: ['US', 'GB'] } }, { preferences: { workCountries: ['US'] } }, { preferences: {} }])
    expect(Object.fromEntries(demand)).toEqual({ US: 2, GB: 1 })
  })
})

describe('jobReaches', () => {
  const job = (countries: string[], workplace = 'onsite', remote_scope: string | null = null) => ({ countries, workplace, remote_scope })

  it('reaches people in the job’s country', () => {
    expect(jobReaches(job(['DE']), ['DE', 'FR'])).toBe(true)
    expect(jobReaches(job(['JP']), ['DE'])).toBe(false)
  })

  it('reaches people through remote roles open to them', () => {
    expect(jobReaches(job([], 'remote', 'global'), ['IN'])).toBe(true)
    expect(jobReaches(job([], 'remote', null), ['IN'])).toBe(true)
    expect(jobReaches(job([], 'remote', 'eu'), ['DE'])).toBe(true)
    expect(jobReaches(job([], 'remote', 'eu'), ['GB'])).toBe(true)
    expect(jobReaches(job([], 'remote', 'us'), ['DE'])).toBe(false)
    expect(jobReaches(job([], 'hybrid', 'global'), ['DE'])).toBe(false)
  })
})

describe('reachFilter', () => {
  it('builds the same rule as a PostgREST filter', () => {
    expect(reachFilter(['US', 'DE'])).toBe('countries.ov.{US,DE},and(workplace.eq.remote,or(remote_scope.is.null,remote_scope.eq.global,remote_scope.in.(us,eu)))')
  })

  it('leaves out anything that is not a country code', () => {
    expect(reachFilter(['US', 'x),evil'])).toBe('countries.ov.{US},and(workplace.eq.remote,or(remote_scope.is.null,remote_scope.eq.global,remote_scope.in.(us)))')
    expect(reachFilter([])).toBe('and(workplace.eq.remote,or(remote_scope.is.null,remote_scope.eq.global))')
  })
})

describe('scrapeIntervalHours', () => {
  it('scrapes wanted employers every few hours and the rest every few days', () => {
    expect(scrapeIntervalHours(24, true, false)).toBe(6)
    expect(scrapeIntervalHours(24, false, false)).toBe(72)
  })

  it('keeps rendered pages on the default even when wanted', () => {
    expect(scrapeIntervalHours(24, true, true)).toBe(24)
    expect(scrapeIntervalHours(24, false, true)).toBe(72)
  })

  it('keeps an interval an admin set, and the default until demand is known', () => {
    expect(scrapeIntervalHours(12, true, false)).toBe(12)
    expect(scrapeIntervalHours(168, false, false)).toBe(168)
    expect(scrapeIntervalHours(24, null, false)).toBe(24)
  })
})
