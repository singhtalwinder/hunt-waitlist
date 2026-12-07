import { describe, expect, it } from 'vitest'
import { isRetryableLlmError, pickJobsToExplain, type JobScore } from './rank'

const job = (id: string) => ({ id, title: id })
const score = (over: Partial<JobScore> & { score: number }): JobScore => ({ verdict: 'strong', ...over })

describe('pickJobsToExplain', () => {
  it('returns the highest-scoring strong jobs, not the original order', () => {
    const scores = new Map<string, JobScore>([
      ['a', score({ score: 61 })],
      ['b', score({ score: 91 })],
      ['c', score({ score: 74 })],
    ])
    expect(pickJobsToExplain([job('a'), job('b'), job('c')], scores).map((j) => j.id)).toEqual(['b', 'c', 'a'])
  })

  it('does not spend explanation slots on skips or stretches', () => {
    const scores = new Map<string, JobScore>([
      ['skip-high', score({ score: 95, verdict: 'skip' })],
      ['stretch-high', score({ score: 85, verdict: 'stretch' })],
      ['ok', score({ score: 70 })],
    ])
    expect(pickJobsToExplain([job('skip-high'), job('stretch-high'), job('ok')], scores).map((j) => j.id)).toEqual(['ok'])
  })

  it('caps at the limit and ignores jobs the score pass missed', () => {
    const scores = new Map<string, JobScore>([
      ['a', score({ score: 90 })],
      ['b', score({ score: 80 })],
      ['c', score({ score: 70 })],
    ])
    expect(pickJobsToExplain([job('a'), job('b'), job('c'), job('unscored')], scores, 2).map((j) => j.id)).toEqual(['a', 'b'])
  })

  it('breaks ties on id so the explained set is stable', () => {
    const scores = new Map<string, JobScore>([
      ['m', score({ score: 80 })],
      ['a', score({ score: 80 })],
    ])
    expect(pickJobsToExplain([job('m'), job('a')], scores).map((j) => j.id)).toEqual(['a', 'm'])
  })
})

describe('isRetryableLlmError', () => {
  it('retries provider outages and not schema misses', () => {
    expect(isRetryableLlmError(new Error('429 Too Many Requests'))).toBe(true)
    expect(isRetryableLlmError(new Error('Rate limit exceeded'))).toBe(true)
    expect(isRetryableLlmError(new Error('fetch failed'))).toBe(true)
    expect(isRetryableLlmError(new Error('No object generated: invalid schema'))).toBe(false)
    expect(isRetryableLlmError('429')).toBe(false)
  })
})
