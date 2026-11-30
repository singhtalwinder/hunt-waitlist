import { describe, expect, it } from 'vitest'
import { adjacentSeniorities, applyCareerChange, applyTrack, defaultPreferences, emptyProfile, readPreferences, type ResumeProfile } from '@/lib/candidate/profile'
import { heuristicExplanation, passesHardFilters, skillOverlap, verdictFor, visibleVerdicts, type MatchableJob } from './score'

const job = (over: Partial<MatchableJob> = {}): MatchableJob => ({
  id: 'j1',
  title: 'Senior Backend Engineer',
  company_id: 'c1',
  role_family: 'engineering',
  seniority: 'senior',
  skills: ['Go', 'PostgreSQL', 'Kubernetes', 'AWS'],
  regions: ['uk'],
  remote_scope: null,
  workplace: 'hybrid',
  employment_type: 'full_time',
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  ...over,
})

const profile: ResumeProfile = {
  ...emptyProfile(),
  headline: 'Backend engineer',
  seniority: 'senior',
  roleFamilies: ['engineering'],
  skills: ['Go', 'Postgresql', 'Docker', 'AWS'],
}
const prefs = { ...defaultPreferences(profile), regions: ['uk' as const, 'eu' as const] }

describe('passesHardFilters', () => {
  it('passes a job that fits', () => expect(passesHardFilters(job(), prefs)).toBe(true))
  it('drops other role families but keeps unknown ones', () => {
    expect(passesHardFilters(job({ role_family: 'sales' }), prefs)).toBe(false)
    expect(passesHardFilters(job({ role_family: null }), prefs)).toBe(true)
  })
  it('drops jobs outside chosen regions unless remote-global', () => {
    expect(passesHardFilters(job({ regions: ['us'] }), prefs)).toBe(false)
    expect(passesHardFilters(job({ regions: ['us'], remote_scope: 'global' }), prefs)).toBe(true)
  })
  it('respects workplace preferences, ignoring unknown', () => {
    const remoteOnly = { ...prefs, workplaces: ['remote' as const] }
    expect(passesHardFilters(job({ workplace: 'onsite' }), remoteOnly)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'unknown' }), remoteOnly)).toBe(true)
  })
  it('drops contracts only when asked', () => {
    expect(passesHardFilters(job({ employment_type: 'contract' }), prefs)).toBe(true)
    expect(passesHardFilters(job({ employment_type: 'contract' }), { ...prefs, avoid: ['contract'] })).toBe(false)
  })
  it('drops on-site roles abroad for people who will not relocate, and keeps remote and unlisted ones', () => {
    const local = { ...prefs, homeCountry: 'GB', relocation: 'no' as const }
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), local)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'hybrid', countries: ['DE'] }), { ...local, relocation: 'country' as const })).toBe(false)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB'] }), local)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB', 'DE'] }), local)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', countries: ['DE'] }), local)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: [] }), local)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'unknown', countries: ['DE'] }), local)).toBe(true)
  })
  it('lets people who would move abroad, or never said, see roles in other countries', () => {
    const abroad = { ...prefs, homeCountry: 'GB', relocation: 'international' as const }
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), abroad)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), { ...prefs, homeCountry: 'GB' })).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), { ...prefs, relocation: 'no' as const })).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), { ...prefs, homeCountry: 'OTHER', relocation: 'no' as const })).toBe(true)
  })
  it('filters by employment type only when chosen, and counts temporary as contract', () => {
    const ft = { ...prefs, employmentTypes: ['full_time' as const] }
    expect(passesHardFilters(job({ employment_type: 'part_time' }), ft)).toBe(false)
    expect(passesHardFilters(job({ employment_type: 'internship' }), ft)).toBe(false)
    expect(passesHardFilters(job({ employment_type: 'full_time' }), ft)).toBe(true)
    expect(passesHardFilters(job({ employment_type: null }), ft)).toBe(true)
    expect(passesHardFilters(job({ employment_type: 'part_time' }), prefs)).toBe(true)
    expect(passesHardFilters(job({ employment_type: 'temporary' }), { ...prefs, employmentTypes: ['contract' as const] })).toBe(true)
    expect(passesHardFilters(job({ employment_type: 'temporary' }), ft)).toBe(false)
  })
  it('keeps people-manager roles away from hands-on candidates only', () => {
    // No level filter, so only the track decides.
    const ic = { ...prefs, seniorities: [], track: 'ic' as const }
    expect(passesHardFilters(job({ seniority: 'manager' }), ic)).toBe(false)
    expect(passesHardFilters(job({ seniority: 'director' }), ic)).toBe(false)
    expect(passesHardFilters(job({ seniority: 'staff' }), ic)).toBe(true)
    expect(passesHardFilters(job({ seniority: null }), ic)).toBe(true)
    expect(passesHardFilters(job({ seniority: 'manager' }), { ...prefs, seniorities: [], track: 'either' as const })).toBe(true)
  })
  it('drops jobs that clearly pay below the minimum in the same currency', () => {
    const p = { ...prefs, minSalary: 100_000, salaryCurrency: 'GBP' as const }
    expect(passesHardFilters(job({ salary_max: 70_000, salary_currency: 'GBP' }), p)).toBe(false)
    expect(passesHardFilters(job({ salary_max: 95_000, salary_currency: 'GBP' }), p)).toBe(true)
    expect(passesHardFilters(job({ salary_max: 70_000, salary_currency: 'USD' }), p)).toBe(true)
  })
})

describe('heuristic scoring', () => {
  it('matches skills case- and punctuation-insensitively', () => {
    expect(skillOverlap(['PostgreSQL', 'Go'], ['postgresql', 'go']).shared).toEqual(['PostgreSQL', 'Go'])
  })
  it('scores a strong fit above a poor one', () => {
    const good = heuristicExplanation(job(), profile, prefs, 0.78)
    const poor = heuristicExplanation(job({ skills: ['Salesforce'], seniority: 'intern', role_family: 'sales' }), profile, prefs, 0.5)
    expect(good.score).toBeGreaterThan(poor.score)
    expect(good.verdict).toBe('strong')
    expect(poor.verdict).toBe('skip')
    expect(good.explanation.strengths[0]).toContain('Go')
  })
  it('maps scores to verdicts and strictness to visibility', () => {
    expect([verdictFor(80), verdictFor(60), verdictFor(30)]).toEqual(['strong', 'stretch', 'skip'])
    expect(visibleVerdicts('strict')).toEqual(['strong'])
    expect(visibleVerdicts('wide')).toEqual(['strong', 'stretch'])
  })
})

describe('preferences', () => {
  it('defaults to adjacent levels', () => {
    expect(adjacentSeniorities('senior')).toEqual(['mid', 'senior', 'staff'])
    expect(adjacentSeniorities('intern')).toEqual(['intern', 'junior'])
    expect(adjacentSeniorities('manager')).toEqual(['manager', 'director', 'senior', 'staff'])
  })
  it('reads bad jsonb without throwing', () => {
    expect(readPreferences({ regions: 'nope' }).regions).toEqual(['us', 'uk', 'eu'])
    expect(readPreferences(null).strictness).toBe('mostly-strong')
  })

  it('drops avoid options we can no longer tell from a listing', () => {
    expect(readPreferences({ avoid: ['early-stage', 'contract', 'enterprise'] }).avoid).toEqual(['contract'])
  })

  it('applies the career track to levels', () => {
    expect(applyTrack(['manager', 'director', 'senior', 'staff'], 'ic')).toEqual(['senior', 'staff'])
    expect(applyTrack(['mid', 'senior', 'staff'], 'management')).toEqual(['mid', 'senior', 'staff', 'manager'])
    expect(applyTrack(['mid', 'senior'], 'either')).toEqual(['mid', 'senior'])
    expect(applyTrack([], 'management')).toEqual([])
  })

  it('lets career changers in one rung below their level', () => {
    expect(applyCareerChange(['senior', 'staff'], 'switch')).toEqual(['mid', 'senior', 'staff'])
    expect(applyCareerChange(['mid', 'senior'], 'switch')).toEqual(['junior', 'mid', 'senior'])
    expect(applyCareerChange(['mid', 'senior', 'staff'], 'adjacent')).toEqual(['mid', 'senior', 'staff'])
    expect(applyCareerChange(['junior'], 'switch')).toEqual(['junior'])
    expect(applyCareerChange(['manager', 'director'], 'switch')).toEqual(['manager', 'director'])
    expect(applyCareerChange([], 'switch')).toEqual([])
  })

  it('reads preferences saved before these questions existed', () => {
    const prefs = readPreferences({ regions: ['uk'], workplaces: ['remote'], seniorities: [], roleFamilies: ['data'], strictness: 'strict' })
    expect(prefs.careerChange).toBeNull()
    expect(prefs.companyTypes).toEqual([])
    expect(prefs.relocation).toBeNull()
    expect(prefs.employmentTypes).toEqual([])
  })

  it('reads preferences saved before career-path questions existed', () => {
    const legacy = { regions: ['uk'], workplaces: ['remote'], seniorities: [], roleFamilies: ['data'], strictness: 'strict' }
    const prefs = readPreferences(legacy)
    expect(prefs.regions).toEqual(['uk'])
    expect(prefs.targetRoles).toEqual([])
    expect(prefs.track).toBeNull()
  })
})
