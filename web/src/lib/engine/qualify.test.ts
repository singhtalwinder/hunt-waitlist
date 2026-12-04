import { describe, expect, it } from 'vitest'
import { evaluationPlacement, isInMarket, qualifyJobs } from './qualify'
import type { ExtractedJob } from './types'

function job(location: string | null): ExtractedJob {
  return {
    externalId: null,
    url: 'https://acme.com/jobs/1',
    applyUrl: null,
    title: 'Software Engineer',
    description: null,
    department: null,
    location,
    workplace: 'unknown',
    employmentType: null,
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    countryCodes: [],
  }
}

describe('isInMarket', () => {
  it('needs three located roles, or a fifth of the list', () => {
    expect(isInMarket({ jobs: 10, inRegionJobs: 1 })).toBe(false)
    expect(isInMarket({ jobs: 10, inRegionJobs: 3 })).toBe(true)
    expect(isInMarket({ jobs: 4, inRegionJobs: 1 })).toBe(true)
  })
})

describe('evaluationPlacement', () => {
  const empty = qualifyJobs([job(null), job(null), job(''), job(null)])

  it('uses job text when the list is located', () => {
    const q = qualifyJobs([job('Berlin'), job('Munich'), job('Hamburg'), job(null)])
    expect(evaluationPlacement(q, 'us')).toEqual({ placed: true, region: 'eu', how: 'jobs' })
  })

  it('falls back to the company region when the list prints no locations', () => {
    expect(evaluationPlacement(empty, 'eu')).toEqual({ placed: true, region: 'eu', how: 'company' })
    expect(evaluationPlacement(empty, 'unknown')).toEqual({ placed: false, region: null, how: null })
    expect(evaluationPlacement(empty, null)).toEqual({ placed: false, region: null, how: null })
  })

  it('prefers sampled job pages over the company region', () => {
    expect(evaluationPlacement(empty, 'us', 'uk')).toEqual({ placed: true, region: 'uk', how: 'samples' })
  })
})
