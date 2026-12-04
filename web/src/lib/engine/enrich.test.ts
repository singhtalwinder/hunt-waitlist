import { describe, expect, it } from 'vitest'
import { deriveFields, pickJobsToDescribe, shouldEnrichJob } from './enrich'
import { DETAIL_DESCRIPTION_METHODS, listingOmitsDescription } from './extract'
import { SOURCE_METHODS } from './types'

const job = (id: string, description: string | null = null) => ({ id, description })

describe('listingOmitsDescription', () => {
  it('covers every source method, matching the describeJob switch', () => {
    expect(SOURCE_METHODS.filter(listingOmitsDescription).sort()).toEqual([...DETAIL_DESCRIPTION_METHODS].sort())
    expect(listingOmitsDescription('greenhouse')).toBe(false)
    expect(listingOmitsDescription('smartrecruiters')).toBe(true)
    expect(listingOmitsDescription(null)).toBe(false)
  })
})

describe('pickJobsToDescribe', () => {
  it('splits the budget between new jobs and backfill, then uses leftover slots', () => {
    const unenriched = [job('n1'), job('n2'), job('n3'), job('has-text', 'hello')]
    const backfill = [job('n1'), job('b1'), job('b2'), job('b3')]
    expect(pickJobsToDescribe(unenriched, backfill, 4).map((j) => j.id)).toEqual(['n1', 'n2', 'b1', 'b2'])
    expect(pickJobsToDescribe(unenriched, [], 4).map((j) => j.id)).toEqual(['n1', 'n2', 'n3'])
    expect(pickJobsToDescribe([], backfill, 2).map((j) => j.id)).toEqual(['n1', 'b1'])
  })
})

describe('deriveFields', () => {
  const job = {
    id: '1',
    company_id: 'c',
    url: 'https://jobs.example.com/1',
    external_id: null,
    title: 'Site CTO',
    description: '7-8+ years of hands-on software engineering. Ship production code.',
    location_raw: 'HQ',
    countries: [] as string[],
    workplace: 'unknown',
    employment_type: 'full_time',
    salary_min: null,
    salary_max: null,
    salary_currency: null,
  }

  it('treats a HQ listing as on-site in the company country, and reads CTO as engineering', () => {
    expect(deriveFields(job, { region: 'other', country: 'IL' })).toMatchObject({
      countries: ['IL'],
      workplace: 'onsite',
      role_family: 'engineering',
      seniority: 'executive',
    })
  })

  it('does not pin a remote role to HQ', () => {
    expect(deriveFields({ ...job, workplace: 'remote' }, { region: 'other', country: 'IL' }).workplace).toBe('remote')
  })
})

describe('shouldEnrichJob', () => {
  it('enriches once the listing text is in, or the source never had a separate fetch', () => {
    expect(shouldEnrichJob({ description: 'Built things' }, 'smartrecruiters', 'unattempted')).toBe(true)
    expect(shouldEnrichJob({ description: null }, 'greenhouse', 'unattempted')).toBe(true)
    expect(shouldEnrichJob({ description: null }, null, 'unattempted')).toBe(true)
  })

  it('waits when a listing-omits source still has no description', () => {
    expect(shouldEnrichJob({ description: null }, 'smartrecruiters', 'unattempted')).toBe(false)
    expect(shouldEnrichJob({ description: null }, 'smartrecruiters', 'failed')).toBe(false)
    expect(shouldEnrichJob({ description: null }, 'workday', 'unattempted')).toBe(false)
  })

  it('stamps enriched after a successful fetch that still came back empty', () => {
    expect(shouldEnrichJob({ description: null }, 'smartrecruiters', 'ok')).toBe(true)
  })
})
