import { describe, expect, it } from 'vitest'
import { adjacentSeniorities, applyCareerChange, applyTrack, defaultPreferences, emptyProfile, readPreferences, type ResumeProfile } from '@/lib/candidate/profile'
import { heuristicExplanation, inWantedCountries, passesHardFilters, scopeRegionsFor, skillOverlap, verdictFor, visibleVerdicts, type MatchableJob } from './score'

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
  it('keeps on-site and hybrid roles to the countries they want, and keeps unlisted ones', () => {
    const uk = { ...prefs, workCountries: ['GB'] }
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), uk)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'hybrid', countries: ['DE'] }), uk)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB'] }), uk)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB', 'DE'] }), uk)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: [] }), uk)).toBe(true)
  })
  it('places remote roles by what they are open to', () => {
    const us = { ...prefs, workCountries: ['US'] }
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'global', countries: [] }), us)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'us', countries: ['US'] }), us)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'eu', countries: [] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'other', countries: ['BR'] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: [] }), us)).toBe(true)
    // Europe-wide listings include the UK.
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'eu', countries: [] }), { ...prefs, workCountries: ['GB'] })).toBe(true)
  })
  it('matches jobs outside the US, UK and Europe by country', () => {
    const india = { ...prefs, regions: ['other' as const], workCountries: ['IN'] }
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'onsite', countries: ['IN'] }), india)).toBe(true)
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'onsite', countries: ['BR'] }), india)).toBe(false)
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'remote', remote_scope: 'other', countries: ['IN'] }), india)).toBe(true)
    expect(passesHardFilters(job({ regions: ['uk'], workplace: 'onsite', countries: ['GB'] }), india)).toBe(false)
  })
  it('never shortlists out a job the country rule would accept (SQL prefilter mirrors it)', () => {
    // The same rule as the country clause in shortlist_jobs (migration 20261204000029).
    const sqlPrefilter = (j: { workplace: string | null; countries: string[]; remote_scope: string | null }, want: string[]) => {
      if (!want.length || !j.countries.length || j.countries.some((c) => want.includes(c))) return true
      const scopes = scopeRegionsFor(want)
      return !['onsite', 'hybrid'].includes(j.workplace ?? 'unknown') && (j.remote_scope === null || j.remote_scope === 'global' || scopes.includes(j.remote_scope))
    }
    const wants = [[], ['SG'], ['IN', 'JP'], ['US'], ['GB'], ['DE', 'FR'], ['BR'], ['AE', 'ZA'], ['US', 'SG']]
    const countryLists = [[], ['SG'], ['IN'], ['JP', 'KR'], ['US'], ['GB'], ['DE'], ['BR'], ['AE'], ['ZA', 'NG']]
    const scopes = [null, 'global', 'us', 'uk', 'eu', 'other']
    for (const want of wants) {
      for (const countries of countryLists) {
        for (const workplace of ['onsite', 'hybrid', 'remote', 'unknown', null]) {
          for (const remote_scope of scopes) {
            const j = { workplace, countries, remote_scope }
            if (inWantedCountries(j, want)) expect(sqlPrefilter(j, want), JSON.stringify({ want, ...j })).toBe(true)
          }
        }
      }
    }
  })
  it('drops other markets from a Singapore candidate shortlist before the 80 are chosen', () => {
    const want = ['SG']
    const prefilter = (countries: string[], remote_scope: string | null, workplace: string) =>
      !countries.length || countries.includes('SG') || (!['onsite', 'hybrid'].includes(workplace) && (remote_scope === null || remote_scope === 'global' || scopeRegionsFor(want).includes(remote_scope)))
    expect(prefilter(['IN'], null, 'onsite')).toBe(false)
    expect(prefilter(['BR'], 'other', 'remote')).toBe(false)
    expect(prefilter(['SG'], null, 'onsite')).toBe(true)
    expect(prefilter(['JP', 'SG'], 'other', 'remote')).toBe(true)
    expect(prefilter([], 'other', 'remote')).toBe(true)
  })
  it('lists the region-wide remote jobs a country can take, never the rest-of-world bucket', () => {
    expect(scopeRegionsFor(['SG', 'IN'])).toEqual([])
    expect(scopeRegionsFor(['US', 'SG'])).toEqual(['us'])
    expect(scopeRegionsFor(['GB']).sort()).toEqual(['eu', 'uk'])
    expect(scopeRegionsFor(['DE'])).toEqual(['eu'])
  })
  it('compares salaries across currencies by converting them', () => {
    const rates = { USD: 1, GBP: 0.8, INR: 80 }
    const p = { ...prefs, minSalary: 100_000, salaryCurrency: 'GBP' as const }
    // $100k is about £80k: below a £100k minimum.
    expect(passesHardFilters(job({ salary_max: 100_000, salary_currency: 'USD' }), p, rates)).toBe(false)
    // $150k is about £120k: fine.
    expect(passesHardFilters(job({ salary_max: 150_000, salary_currency: 'USD' }), p, rates)).toBe(true)
    // 5m INR is about £50k.
    expect(passesHardFilters(job({ salary_max: 5_000_000, salary_currency: 'INR' }), p, rates)).toBe(false)
    // No rate for the currency: left alone rather than guessed.
    expect(passesHardFilters(job({ salary_max: 1_000, salary_currency: 'XYZ' }), p, rates)).toBe(true)
  })
  it('shows everything we cover when no country is chosen', () => {
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), { ...prefs, workCountries: [] })).toBe(true)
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
  it('drops jobs that clearly pay below the minimum', () => {
    const p = { ...prefs, minSalary: 100_000, salaryCurrency: 'GBP' as const }
    expect(passesHardFilters(job({ salary_max: 70_000, salary_currency: 'GBP' }), p)).toBe(false)
    expect(passesHardFilters(job({ salary_max: 95_000, salary_currency: 'GBP' }), p)).toBe(true)
    // In another currency it's converted: $70k is well under £100k.
    expect(passesHardFilters(job({ salary_max: 70_000, salary_currency: 'USD' }), p)).toBe(false)
    expect(passesHardFilters(job({ salary_max: 200_000, salary_currency: 'USD' }), p)).toBe(true)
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
    expect(readPreferences({ regions: 'nope' }).regions).toEqual(['us', 'uk', 'eu', 'other'])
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
    expect(prefs.workCountries).toEqual([])
    expect(prefs.employmentTypes).toEqual([])
  })

  it('reads preferences saved before career-path questions existed', () => {
    const legacy = { regions: ['uk'], workplaces: ['remote'], seniorities: [], roleFamilies: ['data'], strictness: 'strict' }
    const prefs = readPreferences(legacy)
    // Markets follow from the countries wanted, not a saved list.
    expect(prefs.regions).toEqual(['us', 'uk', 'eu', 'other'])
    expect(prefs.targetRoles).toEqual([])
    expect(prefs.track).toBeNull()
  })

  it('turns an old "will not relocate" answer into the country they live in', () => {
    const stay = readPreferences({ regions: ['us'], workplaces: ['onsite'], seniorities: [], roleFamilies: [], strictness: 'strict', homeCountry: 'GB', relocation: 'country' })
    expect(stay.workCountries).toEqual(['GB'])
    expect(stay.regions).toEqual(['uk'])
    const abroad = readPreferences({ regions: ['us'], workplaces: ['onsite'], seniorities: [], roleFamilies: [], strictness: 'strict', homeCountry: 'GB', relocation: 'international' })
    expect(abroad.workCountries).toEqual([])
  })
  it('searches the rest of the world when the countries wanted are outside the US, UK and Europe', () => {
    const prefs = readPreferences({ workCountries: ['HK', 'IN'], workplaces: ['remote'], seniorities: [], roleFamilies: [], strictness: 'strict' })
    expect(prefs.workCountries).toEqual(['HK', 'IN'])
    expect(prefs.regions).toEqual(['other'])
  })

  it('searches every market when no country is picked', () => {
    const prefs = readPreferences({ workCountries: [], workplaces: ['remote'], seniorities: [], roleFamilies: [], strictness: 'strict' })
    expect(prefs.regions).toEqual(['us', 'uk', 'eu', 'other'])
  })
})
