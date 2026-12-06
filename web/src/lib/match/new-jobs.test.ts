import { describe, expect, it } from 'vitest'
import { dueForNewJobs, type Arrivals } from './new-jobs'

const arrivals = (partial: Partial<{ byCountry: Record<string, number>; remoteAnywhere: number; byScope: Record<string, number> }>): Arrivals => ({
  byCountry: new Map(Object.entries(partial.byCountry ?? {})),
  remoteAnywhere: partial.remoteAnywhere ?? 0,
  byScope: new Map(Object.entries(partial.byScope ?? {})),
})

describe('dueForNewJobs', () => {
  const alice = { id: 'alice', countries: ['DE'], lastMatchedAt: 1000 }
  const bob = { id: 'bob', countries: ['US'], lastMatchedAt: 1000 }

  it('picks people whose countries got jobs after their last run', () => {
    expect(dueForNewJobs([alice, bob], arrivals({ byCountry: { DE: 2000, US: 500 } }))).toEqual(['alice'])
  })

  it('counts remote roles open anywhere for everyone', () => {
    expect(dueForNewJobs([alice, bob], arrivals({ remoteAnywhere: 1500 }))).toEqual(['alice', 'bob'])
  })

  it('counts region-wide remote roles only for people in that region', () => {
    expect(dueForNewJobs([alice, bob], arrivals({ byScope: { eu: 1500 } }))).toEqual(['alice'])
  })

  it('leaves out people with nothing new', () => {
    expect(dueForNewJobs([alice, bob], arrivals({ byCountry: { DE: 1000 } }))).toEqual([])
  })
})
