import { beforeEach, describe, expect, it, vi } from 'vitest'

const calls: { applied: Record<string, string[]>; offset: number }[] = []

// A fake tenant of 5,000 jobs split across 4 job families; one query can only page through 2,000.
const FAMILIES: Record<string, number> = { eng: 1500, ops: 1400, sales: 1300, hr: 800 }
const ids = Object.entries(FAMILIES).flatMap(([fam, n]) => Array.from({ length: n }, (_, i) => `${fam}-${i}`))

vi.mock('../http', () => ({
  fetchJson: vi.fn(async (_url: string, opts: { body: { appliedFacets: Record<string, string[]>; offset: number; limit: number } }) => {
    const { appliedFacets, offset, limit } = opts.body
    calls.push({ applied: appliedFacets, offset })
    const fam = appliedFacets.jobFamily?.[0]
    const pool = fam ? ids.filter((i) => i.startsWith(`${fam}-`)) : ids
    const window = offset >= 2000 ? [] : pool.slice(offset, Math.min(offset + limit, 2000))
    const body = {
      total: offset === 0 ? pool.length : 0,
      facets:
        offset === 0
          ? [{ facetParameter: 'jobFamily', values: Object.keys(FAMILIES).map((id) => ({ id, descriptor: id, count: FAMILIES[id] })) }]
          : [],
      jobPostings: window.map((id) => ({ title: id, externalPath: `/job/${id}`, bulletFields: [id], locationsText: 'X' })),
    }
    return { data: body, raw: JSON.stringify(body).slice(0, 50) }
  }),
}))

import { facetGroups, fetchWorkday } from './workday'

beforeEach(() => {
  calls.length = 0
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})

describe('fetchWorkday', () => {
  it('splits boards bigger than the 2000-result window by facet and reads every job', async () => {
    const run = fetchWorkday({ host: 'x.wd1.myworkdayjobs.com', tenant: 'x', site: 'Careers' })
    await vi.runAllTimersAsync()
    const res = await run
    expect(res.jobs).toHaveLength(5000)
    expect(res.complete).toBe(true)
    vi.useRealTimers()
  })
})

describe('fetchWorkday with a request budget', () => {
  it('stops after the budget and keeps what it read, marked incomplete', async () => {
    const run = fetchWorkday({ host: 'x.wd1.myworkdayjobs.com', tenant: 'x', site: 'Careers' }, { maxRequests: 3 })
    await vi.runAllTimersAsync()
    const res = await run
    expect(calls).toHaveLength(3)
    expect(res.jobs).toHaveLength(60)
    expect(res.complete).toBe(false)
    vi.useRealTimers()
  })
})

describe('facetGroups', () => {
  it('flattens nested facet groups', () => {
    const groups = facetGroups([
      { facetParameter: 'locationMainGroup', values: [{ facetParameter: 'locations', values: [{ id: 'a', count: 2 }, { id: 'b', count: 1 }] }] },
      { facetParameter: 'timeType', values: [{ id: 't', count: 3 }] },
    ])
    expect(groups.map((g) => g.param)).toEqual(['locations', 'timeType'])
  })
})
