import { describe, expect, it } from 'vitest'
import { barFraction, buildSteps, currentProgress, MATCH_STAGES, stageIndex } from './progress'

const now = Date.parse('2026-12-05T10:00:00Z')
const at = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString()

describe('currentProgress', () => {
  it('uses a recent row for a run that is under way', () => {
    expect(currentProgress({ progress: { stage: 'rank' }, updated_at: at(10) }, now)).toEqual({ stage: 'rank' })
  })
  it('ignores a finished run, a dead run, and no row', () => {
    expect(currentProgress({ progress: { stage: 'done' }, updated_at: at(10) }, now)).toBeNull()
    expect(currentProgress({ progress: { stage: 'rank' }, updated_at: at(900) }, now)).toBeNull()
    expect(currentProgress({ progress: { stage: 'nonsense' }, updated_at: at(10) }, now)).toBeNull()
    expect(currentProgress(null, now)).toBeNull()
  })
})

describe('stageIndex', () => {
  it('is the first step until the matcher says otherwise', () => {
    expect(stageIndex(null)).toBe(0)
    expect(stageIndex({ stage: 'rules' })).toBe(3)
  })
})

describe('buildSteps', () => {
  it('marks what is behind, on, and ahead of the shown step', () => {
    expect(buildSteps(0).map((s) => s.state)).toEqual(['active', 'pending', 'pending', 'pending', 'pending', 'pending'])
    expect(buildSteps(4).map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'active', 'pending'])
  })
  it('never puts a number in the commentary', () => {
    for (const step of buildSteps(0)) expect(`${step.title} ${step.note}`).not.toMatch(/\d/)
  })
})

describe('barFraction', () => {
  it('keeps moving inside a step but never reaches the next one', () => {
    const slice = 1 / MATCH_STAGES.length
    expect(barFraction(2, 5000)).toBeGreaterThan(barFraction(2, 0))
    expect(barFraction(2, 10 * 60_000)).toBeLessThan(3 * slice)
    expect(barFraction(2, 0)).toBeGreaterThanOrEqual(2 * slice)
  })
  it('never fills the bar', () => {
    expect(barFraction(5, 10 * 60_000)).toBeLessThan(1)
  })
})
