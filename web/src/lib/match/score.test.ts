import { describe, expect, it } from 'vitest'
import { adjacentSeniorities, applyCareerChange, applyTrack, defaultPreferences, emptyProfile, normalizeLocationPreferences, readPreferences, type Preferences, type ResumeProfile } from '@/lib/candidate/profile'
import { applyTimezoneScore, avoidedIndustries, dedupeJobs, dedupeKey, heuristicExplanation, inWantedCountries, locationBlockers, passesHardFilters, scopeRegionsFor, skillOverlap, timezoneScoreDelta, titleFitsTargets, realWorkplace, verdictFor, visibleVerdicts, withFacts, yearsScoreDelta, type MatchableJob } from './score'
import { resumeEvidence } from './fit'
import { candidateSignals } from './signals'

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
/** Preferences for someone who lives in `home`, with every way of working open. */
const located = (home: string, over: Partial<Preferences> = {}): Preferences => ({
  ...normalizeLocationPreferences({ ...prefs, homeCountry: home, ...over }, { location: null, experience: [] }),
  regions: ['us', 'uk', 'eu', 'other'],
})

describe('what a listing really is', () => {
  it('believes "Hybrid" over a feed that calls the job remote, unless the listing also says remote', () => {
    expect(realWorkplace({ workplace: 'remote', location_raw: 'Hybrid - Dublin', title: 'Engineer' })).toBe('hybrid')
    expect(realWorkplace({ workplace: 'remote', location_raw: 'Hybrid or Remote - Dublin', title: 'Engineer' })).toBe('remote')
    expect(realWorkplace({ workplace: 'remote', location_raw: 'Dublin', title: 'Engineer' })).toBe('remote')
    expect(realWorkplace({ workplace: 'onsite', location_raw: 'Hybrid', title: 'Engineer' })).toBe('onsite')
  })
  it('keeps a hybrid office job out of a search for remote work abroad', () => {
    const remoteUs = { ...prefs, workCountries: ['US'], workplaces: ['remote' as const] }
    const dublin = job({ workplace: 'remote', location_raw: 'Hybrid - Dublin', countries: ['IE'], remote_scope: null })
    expect(passesHardFilters(withFacts(dublin), remoteUs)).toBe(false)
  })
  it('drops a job that requires a licence the resume does not show, but only when there is a resume to read', () => {
    const p = { ...profile, headline: 'Finance manager', summary: 'Budgeting and reporting for a county. '.repeat(10), skills: ['Budgeting', 'Excel'] }
    const who = candidateSignals({ languages: [], homeCountry: null, sponsorship: null, evidence: resumeEvidence(p) })
    const cpa = job({ role_family: 'engineering', job_facts: { languages: [], timezone_limit: null, visa_sponsorship: null, required_skills: ['CPA', 'US GAAP'] } })
    expect(passesHardFilters(cpa, prefs, undefined, who)).toBe(false)
    expect(passesHardFilters(cpa, prefs, undefined, candidateSignals({ languages: [], homeCountry: null, sponsorship: null, evidence: 'finance' }))).toBe(true)
  })
})

describe('passesHardFilters', () => {
  it('passes a job that fits', () => expect(passesHardFilters(job(), prefs)).toBe(true))
  it('drops other role families but keeps unknown ones', () => {
    expect(passesHardFilters(job({ title: 'Account Executive', role_family: 'sales' }), prefs)).toBe(false)
    expect(passesHardFilters(job({ role_family: 'other' }), prefs)).toBe(true)
    expect(passesHardFilters(job({ role_family: null }), prefs)).toBe(true)
  })
  it('never drops a job just because we cannot read its title', () => {
    expect(passesHardFilters(job({ title: 'Mystery Role', role_family: 'other' }), prefs)).toBe(true)
    expect(passesHardFilters(job({ title: 'Mystery Role', role_family: 'other' }), { ...prefs, targetRoles: ['Backend Engineer'] }, undefined, undefined)).toBe(true)
  })
  it('uses the model label for a title the rules cannot place', () => {
    const label = (family: string, confidence: 'high' | 'low') => ({ family: family as never, shape: 'ic' as const, seniority: null, confidence })
    const sure = { title: 'Conseiller juridique', role_family: 'other', title_profile: label('legal', 'high') }
    expect(passesHardFilters(job(sure), prefs)).toBe(false)
    expect(passesHardFilters(job({ ...sure, title_profile: label('legal', 'low') }), prefs)).toBe(true)
    expect(passesHardFilters(job({ ...sure, title_profile: label('engineering', 'high') }), prefs)).toBe(true)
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
  it('keeps on-site and hybrid roles to the countries they want, and drops ones that named none', () => {
    const uk = located('GB')
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['DE'] }), uk)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'hybrid', countries: ['DE'] }), uk)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB'] }), uk)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB', 'DE'] }), uk)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: [] }), uk)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'unknown', countries: [] }), uk)).toBe(false)
  })
  it('places remote roles by what they are open to', () => {
    const us = located('US')
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'global', countries: [] }), us)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'us', countries: ['US'] }), us)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'eu', countries: [] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'other', countries: ['BR'] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'other', countries: [] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: [] }), us)).toBe(true)
    // "Remote - Vietnam" is for people in Vietnam, even with no region on it.
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: ['VN'] }), us)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: ['US', 'VN'] }), us)).toBe(true)
    // Europe-wide listings include the UK.
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'eu', countries: [] }), located('GB'))).toBe(true)
  })
  it('matches jobs outside the US, UK and Europe by country', () => {
    const india = located('IN')
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'onsite', countries: ['IN'] }), india)).toBe(true)
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'onsite', countries: ['BR'] }), india)).toBe(false)
    expect(passesHardFilters(job({ regions: ['other'], workplace: 'remote', remote_scope: 'other', countries: ['IN'] }), india)).toBe(true)
    expect(passesHardFilters(job({ regions: ['uk'], workplace: 'onsite', countries: ['GB'] }), india)).toBe(false)
  })
  it('never shortlists out a job the country rule would accept (SQL prefilter mirrors it)', () => {
    // The same rule as the country clause in shortlist_jobs (migration 20261204000029).
    const sqlPrefilter = (j: { workplace: string | null; countries: string[]; remote_scope: string | null }, want: string[]) => {
      if (!want.length || j.countries.some((c) => want.includes(c))) return true
      const scopes = scopeRegionsFor(want)
      return j.workplace === 'remote' && (j.remote_scope === null || j.remote_scope === 'global' || scopes.includes(j.remote_scope))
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
      countries.includes('SG') || (workplace === 'remote' && (remote_scope === null || remote_scope === 'global' || scopeRegionsFor(want).includes(remote_scope)))
    expect(prefilter(['IN'], null, 'onsite')).toBe(false)
    expect(prefilter(['BR'], 'other', 'remote')).toBe(false)
    expect(prefilter(['SG'], null, 'onsite')).toBe(true)
    expect(prefilter(['JP', 'SG'], 'other', 'remote')).toBe(true)
    expect(prefilter([], null, 'remote')).toBe(true)
    expect(prefilter([], 'other', 'remote')).toBe(false)
    expect(prefilter([], null, 'unknown')).toBe(false)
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
    const mgmt = { ...prefs, seniorities: [], track: 'management' as const }
    expect(passesHardFilters(job({ seniority: 'senior' }), mgmt)).toBe(false)
    expect(passesHardFilters(job({ seniority: 'director' }), mgmt)).toBe(true)
  })
  it('applies onboarding dealbreakers when the listing actually says so', () => {
    const facts = (over: Record<string, unknown>) => ({ languages: [] as string[], timezone_limit: null, visa_sponsorship: 'unknown', ...over })
    expect(passesHardFilters(job({ job_facts: facts({ on_call: true }) }), { ...prefs, avoid: ['oncall'] })).toBe(false)
    expect(passesHardFilters(job({ job_facts: facts({ travel: 'frequent' }) }), { ...prefs, avoid: ['travel'] })).toBe(false)
    expect(passesHardFilters(job({ job_facts: facts({ clearance: 'required' }) }), { ...prefs, avoid: ['clearance'] })).toBe(false)
    expect(passesHardFilters(job({ industry: 'financial_services' }), { ...prefs, avoid: ['finance'] })).toBe(false)
    expect(passesHardFilters(job({ title: 'Protocol Engineer', description: 'Build our L2 blockchain' }), { ...prefs, avoid: ['crypto'] })).toBe(false)
    expect(passesHardFilters(job({ job_facts: facts({ on_call: true }) }), prefs)).toBe(true)
  })
  it('drops jobs that ask for more years than they have', () => {
    const facts = (years_min: number) => ({ languages: [] as string[], timezone_limit: null, visa_sponsorship: 'unknown', years_min })
    const who = { languages: [] as string[], homeCountry: null, needsSponsorship: false, utcRange: null, yearsExperience: 6 }
    expect(passesHardFilters(job({ job_facts: facts(10) }), prefs, undefined, who)).toBe(false)
    expect(passesHardFilters(job({ job_facts: facts(7) }), prefs, undefined, who)).toBe(true)
    expect(passesHardFilters(job({ job_facts: facts(10) }), { ...prefs, strictness: 'strict' as const }, undefined, who)).toBe(false)
    expect(passesHardFilters(job({ job_facts: facts(7) }), prefs)).toBe(true)
  })

  it('keeps generalist leadership in the same field, and drops a different occupation', () => {
    const aiming = { ...prefs, roleFamilies: ['operations' as const], targetRoles: ['Director of Operations', 'Managing Director'] }
    expect(titleFitsTargets('General Manager', aiming.targetRoles)).toBe(true)
    expect(titleFitsTargets('Country Manager', aiming.targetRoles)).toBe(true)
    expect(titleFitsTargets('City Manager', aiming.targetRoles)).toBe(true)
    expect(titleFitsTargets('Ocean Procurement Manager', aiming.targetRoles, 'operations')).toBe(true)
    expect(titleFitsTargets('Head of Operations', aiming.targetRoles)).toBe(true)
    expect(titleFitsTargets('Site CTO', aiming.targetRoles, 'engineering')).toBe(false)
    expect(titleFitsTargets('Engineering Manager', aiming.targetRoles)).toBe(false)
    expect(titleFitsTargets('Chief Marketing Officer', aiming.targetRoles)).toBe(false)
    expect(passesHardFilters(job({ title: 'General Manager', role_family: 'operations' }), aiming)).toBe(true)
    expect(passesHardFilters(job({ title: 'Country Manager', role_family: 'other' }), aiming)).toBe(true)
    expect(passesHardFilters(job({ title: 'Site CTO', role_family: 'engineering' }), aiming)).toBe(false)
    expect(passesHardFilters(job({ title: 'Site CTO', role_family: 'other' }), aiming)).toBe(false)
  })

  it('drops a posting whose required skillset the candidate does not have', () => {
    const aiming = { ...prefs, roleFamilies: ['operations' as const], targetRoles: ['Director of Operations', 'Managing Director'] }
    const who = {
      languages: [] as string[],
      homeCountry: null,
      needsSponsorship: false,
      utcRange: null as [number, number] | null,
      yearsExperience: 8,
      families: ['operations'],
      skills: ['Logistics'],
    }
    const facts = (required_skills: string[]) => ({
      languages: [] as string[],
      timezone_limit: null,
      visa_sponsorship: 'unknown',
      required_skills,
    })
    expect(passesHardFilters(job({ title: 'General Manager', role_family: 'other', job_facts: facts([]) }), aiming, undefined, who)).toBe(true)
    expect(passesHardFilters(job({ title: 'Head of Operations', role_family: 'operations', job_facts: facts(['Python', 'Kubernetes']) }), aiming, undefined, who)).toBe(false)
    expect(passesHardFilters(job({ title: 'Site CTO', role_family: 'engineering', job_facts: facts(['Python']) }), aiming, undefined, who)).toBe(false)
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

  it('reduces remote scores as the team’s hours get further from the candidate', () => {
    const now = new Date('2026-12-04T12:00:00Z')
    const ng = candidateSignals({ languages: ['English'], homeCountry: 'NG', sponsorship: 'no' }, now)
    const local = job({ workplace: 'remote', countries: ['NG'], remote_scope: 'other', regions: ['other'] })
    const london = job({ workplace: 'remote', countries: ['GB'], remote_scope: 'uk', regions: ['uk'] })
    const india = job({ workplace: 'remote', countries: ['IN'], remote_scope: 'other', regions: ['other'] })
    expect(timezoneScoreDelta(local, ng, now)).toBe(0)
    expect(timezoneScoreDelta(london, ng, now)).toBe(-5)
    expect(timezoneScoreDelta(india, ng, now)).toBeLessThan(timezoneScoreDelta(london, ng, now))
    expect(heuristicExplanation(local, profile, prefs, 0.78, ng).score).toBeGreaterThan(heuristicExplanation(london, profile, prefs, 0.78, ng).score)
    expect(heuristicExplanation(london, profile, prefs, 0.78, ng).score).toBeGreaterThan(heuristicExplanation(india, profile, prefs, 0.78, ng).score)
    expect(timezoneScoreDelta(job({ workplace: 'hybrid', countries: ['US'] }), ng, now)).toBe(0)
    const dropped = applyTimezoneScore({ score: 90, verdict: 'strong' as const }, india, ng, now)
    expect(dropped.score).toBeLessThan(90)
    expect(dropped.verdict).not.toBe('strong')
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
    expect(applyTrack(['mid', 'senior', 'staff'], 'management')).toEqual(['mid', 'senior', 'staff', 'manager', 'director'])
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
    // Moving abroad is for them to name; until they do, the country they live in is the search.
    expect(abroad.workCountries).toEqual(['GB'])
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

describe('avoid', () => {
  it('does not avoid the kind of work they are aiming for', () => {
    const accountant = { ...prefs, roleFamilies: ['finance' as const], avoid: ['finance' as const] }
    expect(passesHardFilters(job({ title: 'Accountant', role_family: 'finance', industry: 'retail' }), accountant)).toBe(true)
    // The industry they ticked is still left out.
    expect(passesHardFilters(job({ title: 'Accountant', role_family: 'finance', industry: 'financial_services' }), accountant)).toBe(false)
    // Someone who is not aiming at finance does not want finance work.
    const designer = { ...prefs, roleFamilies: ['design' as const], avoid: ['finance' as const] }
    expect(passesHardFilters(job({ title: 'Accountant', role_family: 'finance' }), designer)).toBe(false)
  })
  it('names the industries to leave out of the shortlist', () => {
    expect(avoidedIndustries(['finance', 'defense', 'oncall'])).toEqual(['financial_services', 'insurance', 'aerospace_defense'])
    expect(avoidedIndustries([])).toEqual([])
  })
})

describe('dedupeJobs', () => {
  const j = (id: string, title: string, company = 'c1') => ({ id, title, company_id: company })
  it('treats one posting per city or code as the same job', () => {
    expect(dedupeKey(j('1', 'Gold Loan Relationship Officer_Loans Against Gold_Bangalore'))).toBe(
      dedupeKey(j('2', 'Gold Loan Relationship Officer_Loans Against Gold_Ludhiana')),
    )
    expect(dedupeKey(j('1', 'Product Manager_Personal Loan_0408_1288_1100005'))).toBe(dedupeKey(j('2', 'Product Manager_Personal Loan_0412_1780_1053213')))
    expect(dedupeKey(j('1', 'Data Engineer (m/f/d)'))).toBe(dedupeKey(j('2', 'Data Engineer')))
  })
  it('keeps different jobs and different employers apart', () => {
    expect(dedupeKey(j('1', 'Software Engineer - Payments'))).not.toBe(dedupeKey(j('2', 'Software Engineer - Search')))
    expect(dedupeKey(j('1', 'Chief of Staff', 'a'))).not.toBe(dedupeKey(j('2', 'Chief of Staff', 'b')))
  })
  it('keeps the preferred posting in the original order', () => {
    const rank: Record<string, number> = { a: 1, b: 3, c: 2 }
    const out = dedupeJobs([j('a', 'Chief of Staff'), j('x', 'Analyst'), j('b', 'Chief of Staff'), j('c', 'Chief of Staff')], (p, q) => (rank[p.id] ?? 0) - (rank[q.id] ?? 0))
    expect(out.map((o) => o.id)).toEqual(['x', 'b'])
  })
})

describe('crypto and gambling dealbreakers', () => {
  const p = { ...prefs, avoid: ['crypto' as const, 'gambling' as const] }
  const withText = (description: string, title = 'Senior Backend Engineer') => job({ title, description })
  it('does not read "define" or "cryptography" as crypto, or one passing mention as the business', () => {
    const filler = 'You will define the roadmap and own the definition of done. '.repeat(10)
    expect(passesHardFilters(withText(`${filler}We use cryptography for storage.`), p)).toBe(true)
    expect(passesHardFilters(withText(`${filler}Our benefits are better than a casino and we never touched crypto.`), p)).toBe(true)
  })
  it('drops a posting that is about it', () => {
    expect(passesHardFilters(withText('Join our crypto exchange. Crypto custody, crypto trading, DeFi products.'), p)).toBe(false)
    expect(passesHardFilters(withText('Build things.', 'Backend Engineer, Web3 Platform'), p)).toBe(false)
    expect(passesHardFilters(withText('Our online casino and sportsbook serve millions; the casino games team is growing.'), p)).toBe(false)
  })
})

describe('where they can work', () => {
  it('keeps office jobs to where they live and would move, and remote jobs to the countries they name', () => {
    const p = located('US', { relocation: 'international', relocateCountries: ['CA'], remoteCountries: ['GB'] })
    expect(p.workCountries.sort()).toEqual(['CA', 'GB', 'US'])
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['CA'] }), p)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'onsite', countries: ['GB'] }), p)).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: ['GB'] }), p)).toBe(true)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: null, countries: ['CA'] }), p)).toBe(false)
  })
  it('drops what they did not ask for: no office answers for a remote-only search, no remote list for an office-only one', () => {
    const remoteOnly = normalizeLocationPreferences({ ...prefs, homeCountry: 'US', workplaces: ['remote'], relocation: 'international', relocateCountries: ['CA'], remoteCountries: ['GB'] }, { location: null, experience: [] })
    expect(remoteOnly.relocation).toBeNull()
    expect(remoteOnly.relocateCountries).toEqual([])
    expect(remoteOnly.workCountries).toEqual(['GB'])
    const officeOnly = normalizeLocationPreferences({ ...prefs, homeCountry: 'US', workplaces: ['hybrid'], remoteCountries: ['GB'] }, { location: null, experience: [] })
    expect(officeOnly.remoteCountries).toEqual([])
    expect(officeOnly.workCountries).toEqual(['US'])
  })
  it('reads the one country list saved before remote and office were asked apart', () => {
    const old = readPreferences({ workCountries: ['US', 'CA'], homeCountry: 'US', workplaces: ['remote', 'onsite'], seniorities: [], roleFamilies: [], strictness: 'strict' })
    expect(old.remoteCountries).toEqual(['US', 'CA'])
    expect(old.relocateCountries).toEqual(['CA'])
    expect(old.relocation).toBe('international')
    expect(old.workCountries.sort()).toEqual(['CA', 'US'])
  })
  it('does not let a stale fresh-graduate flag outlive a role', () => {
    const exp = [{ title: 'Analyst', company: 'Acme', start: '2022', end: null, highlights: [] }]
    expect(normalizeLocationPreferences({ ...prefs, freshGraduate: true }, { location: null, experience: exp }).freshGraduate).toBe(false)
    expect(normalizeLocationPreferences({ ...prefs, freshGraduate: true }, { location: null, experience: [] }).freshGraduate).toBe(true)
  })
})

describe('office jobs away from where they live', () => {
  const p = located('US')
  const far = job({ workplace: 'onsite', countries: ['US'], location_raw: 'Las Vegas, NV' })
  const who = (relocation: string | null) => candidateSignals({ languages: [], homeCountry: 'US', sponsorship: null, location: 'Ayer, MA', relocation })
  it('are hidden when they will not move, a stretch when they never said, and fine when they would move', () => {
    expect(passesHardFilters(far, p, undefined, who('no'))).toBe(false)
    expect(passesHardFilters(far, p, undefined, who(null))).toBe(true)
    expect(locationBlockers(far, who(null))).toHaveLength(1)
    expect(locationBlockers(far, who('no'))).toHaveLength(0)
    expect(passesHardFilters(far, p, undefined, who('country'))).toBe(true)
    expect(locationBlockers(far, who('country'))).toHaveLength(0)
  })
})

describe('time zones only cap a remote job', () => {
  const hk = candidateSignals({ languages: [], homeCountry: 'HK', sponsorship: null })
  it('keeps it in the list but says it is not a strong fit, and lets a near zone through', () => {
    const us = job({ workplace: 'remote', countries: ['US'], remote_scope: 'us' })
    expect(passesHardFilters(us, located('HK', { remoteCountries: ['US'] }), undefined, hk)).toBe(true)
    expect(locationBlockers(us, hk)[0]).toMatch(/hours/)
    expect(locationBlockers(job({ workplace: 'remote', countries: ['SG'] }), hk)).toEqual([])
    expect(locationBlockers(job({ workplace: 'remote', countries: [] }), hk)).toEqual([])
  })
})

describe('years of experience', () => {
  const who = { yearsExperience: 5 }
  const asks = (years: number) => ({ job_facts: { years_min: years } }) as Pick<MatchableJob, 'job_facts'>
  it('is free within a year, then costs more the further over it asks', () => {
    expect(yearsScoreDelta(asks(5), who)).toBe(0)
    expect(yearsScoreDelta(asks(6), who)).toBe(0)
    expect(yearsScoreDelta(asks(7), who)).toBeLessThan(0)
    expect(yearsScoreDelta(asks(8), who)).toBeLessThan(yearsScoreDelta(asks(7), who))
    expect(yearsScoreDelta(asks(8), { yearsExperience: null })).toBe(0)
  })
  it('hides a job only when it asks far more, and sooner in strict mode', () => {
    const sig = candidateSignals({ languages: [], homeCountry: 'US', sponsorship: null, yearsExperience: 5 })
    const asking = (n: number) => job({ job_facts: { languages: [], timezone_limit: null, visa_sponsorship: null, years_min: n } })
    expect(passesHardFilters(asking(8), prefs, undefined, sig)).toBe(true)
    expect(passesHardFilters(asking(9), prefs, undefined, sig)).toBe(false)
    expect(passesHardFilters(asking(7), { ...prefs, strictness: 'strict' }, undefined, sig)).toBe(false)
    expect(passesHardFilters(asking(6), { ...prefs, strictness: 'strict' }, undefined, sig)).toBe(true)
  })
})
