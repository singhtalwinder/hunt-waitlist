import { describe, expect, it } from 'vitest'
import { defaultPreferences } from '@/lib/candidate/profile'
import { buildSteps, currentProgress, matchCriteria, progressFraction } from './progress'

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

describe('buildSteps', () => {
  const criteria = { search: ['In Singapore'], rules: ['Not: gambling'] }

  it('starts on the first step with nothing known', () => {
    const steps = buildSteps(null, criteria)
    expect(steps.map((s) => s.state)).toEqual(['active', 'pending', 'pending', 'pending', 'pending', 'pending'])
    expect(steps.every((s) => !s.chips)).toBe(true)
  })

  it('shows the criteria a step applied once it is reached, and never a number', () => {
    const steps = buildSteps({ stage: 'rank' }, criteria)
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'done', 'active', 'pending'])
    expect(steps[1].chips).toEqual(['In Singapore'])
    expect(steps[3].chips).toEqual(['Not: gambling'])
    for (const step of buildSteps({ stage: 'write' }, criteria)) expect(`${step.title} ${step.note}`).not.toMatch(/\d/)
  })
})

describe('progressFraction', () => {
  it('moves forward with the stage and never reaches the end', () => {
    expect(progressFraction({ stage: 'rules' })).toBeGreaterThan(progressFraction({ stage: 'search' }))
    expect(progressFraction({ stage: 'write' })).toBeLessThan(1)
    expect(progressFraction(null)).toBeGreaterThan(0)
  })
})

describe('matchCriteria', () => {
  it('words only what they set', () => {
    const prefs = { ...defaultPreferences(null), workCountries: ['SG'], workplaces: ['remote', 'hybrid'] as const, avoid: ['gambling'] as const, minSalary: 120_000, salaryCurrency: 'SGD' }
    const { search, rules } = matchCriteria({ ...prefs, workplaces: [...prefs.workplaces], avoid: [...prefs.avoid] }, null)
    expect(search[0]).toBe('In Singapore')
    expect(search).toContain('Remote or Hybrid')
    expect(rules).toContain('Not: gambling')
    expect(rules.some((r) => r.startsWith('Pays'))).toBe(true)
    expect(rules).toContain('Repeat listings merged into one')
  })
})
