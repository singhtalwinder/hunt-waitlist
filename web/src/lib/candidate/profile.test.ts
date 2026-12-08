import { describe, expect, it } from 'vitest'
import {
  defaultPreferences,
  emptyProfile,
  hasProfileContent,
  normalizeLanguages,
  onboardingNeedsLanguages,
  onboardingNeedsSalary,
  readPreferences,
  readProfile,
  resumeSupplies,
  wantedRoleFamilies,
  wantedSeniorities,
} from './profile'

describe('wantedRoleFamilies', () => {
  it('uses saved families, then target titles, then history when nothing was saved', () => {
    const ops = { ...emptyProfile(), roleFamilies: ['operations' as const], experience: [{ title: 'Managing Director', company: 'Acme', start: null, end: null, highlights: [] }] }
    expect(wantedRoleFamilies(ops, { ...defaultPreferences(ops), roleFamilies: ['operations'], targetRoles: ['Site CTO'] })).toEqual(['operations', 'engineering'])
    expect(wantedRoleFamilies(ops, { ...defaultPreferences(ops), roleFamilies: [], targetRoles: [], careerChange: 'switch' })).toEqual(['operations'])
    const typed = { ...emptyProfile(), experience: [{ title: 'Director of Operations', company: 'Acme', start: null, end: null, highlights: [] }] }
    expect(wantedRoleFamilies(typed, { ...defaultPreferences(), targetRoles: ['Managing Director'] })).toEqual(['operations'])
  })
})

describe('wantedRoleFamilies from the resume', () => {
  it('does not add families the resume only guessed when they named what they are after', () => {
    const lead = { ...emptyProfile(), roleFamilies: ['product' as const, 'engineering' as const] }
    expect(wantedRoleFamilies(lead, { ...defaultPreferences(lead), roleFamilies: [], targetRoles: ['Head of Product'] })).toEqual(['product'])
    // Families they ticked themselves stay.
    expect(wantedRoleFamilies(lead, { ...defaultPreferences(lead), roleFamilies: ['product', 'engineering'], targetRoles: ['Head of Product'] })).toEqual(expect.arrayContaining(['product', 'engineering']))
  })
})

describe('readPreferences', () => {
  it('drops target titles that describe an arrangement rather than a job', () => {
    expect(readPreferences({ targetRoles: ['Remote', 'Product Designer', 'full time'] }).targetRoles).toEqual(['Product Designer'])
  })
})

describe('wantedSeniorities', () => {
  it('adds director when they want to lead, and the level of titles they typed', () => {
    const base = defaultPreferences()
    expect(wantedSeniorities({ ...base, seniorities: ['mid', 'senior', 'staff'], track: 'management' }).sort()).toEqual(['director', 'manager'])
    expect(wantedSeniorities({ ...base, seniorities: ['senior'], targetRoles: ['Director of Operations', 'Managing Director'] })).toEqual(
      expect.arrayContaining(['senior', 'director', 'executive']),
    )
    // The track is a hard rule, so the shortlist never asks for levels it would then drop.
    expect(wantedSeniorities({ ...base, seniorities: ['senior', 'manager'], track: 'ic' })).toEqual(['senior'])
    expect(wantedSeniorities({ ...base, seniorities: [], track: 'management' }).sort()).toEqual(['director', 'manager'])
    expect(wantedSeniorities({ ...base, seniorities: ['manager'], direction: 'more-scope' })).toEqual(expect.arrayContaining(['manager', 'director']))
  })
})

describe('wantedRoleFamilies', () => {
  it('on a career switch, prefers the titles they are heading for', () => {
    const ops = { ...emptyProfile(), roleFamilies: ['operations' as const] }
    expect(wantedRoleFamilies(ops, { ...defaultPreferences(ops), roleFamilies: ['operations'], targetRoles: ['Backend Engineer'], careerChange: 'switch' })).toEqual(['engineering'])
  })
})

describe('hasProfileContent', () => {
  it('treats the blank profile every new account starts with as empty', () => {
    expect(hasProfileContent(null)).toBe(false)
    expect(hasProfileContent(emptyProfile())).toBe(false)
    expect(hasProfileContent(readProfile({ skills: [], summary: '', fullName: null, headline: '', location: null, education: [], seniority: 'mid', experience: [], roleFamilies: [], yearsExperience: null }))).toBe(false)
  })

  it('counts a headline, summary, skills or history as content', () => {
    expect(hasProfileContent({ ...emptyProfile(), headline: 'Operations director' })).toBe(true)
    expect(hasProfileContent({ ...emptyProfile(), summary: 'Runs P&Ls.' })).toBe(true)
    expect(hasProfileContent({ ...emptyProfile(), skills: ['Go'] })).toBe(true)
    expect(hasProfileContent({ ...emptyProfile(), experience: [{ title: 'PM', company: 'Acme', start: null, end: null, highlights: [] }] })).toBe(true)
  })
})

describe('resume languages and salary', () => {
  it('fills languages and salary on old stored profiles', () => {
    const profile = readProfile({
      skills: [],
      summary: '',
      fullName: null,
      headline: 'PM',
      location: null,
      education: [],
      seniority: 'mid',
      experience: [],
      roleFamilies: [],
      yearsExperience: null,
    })
    expect(profile?.languages).toEqual([])
    expect(profile?.desiredSalary).toBeNull()
    expect(profile?.desiredSalaryCurrency).toBeNull()
  })

  it('normalises spoken languages and drops programming languages', () => {
    expect(normalizeLanguages(['english (fluent)', 'Deutsch', 'Python', 'German', 'mandarin chinese'])).toEqual([
      'English',
      'German',
      'Mandarin',
    ])
  })

  it('reads a salary target off the resume into preferences', () => {
    const profile = readProfile({ ...emptyProfile(), desiredSalary: 120_000.4, desiredSalaryCurrency: 'gbp' })
    expect(defaultPreferences(profile).minSalary).toBe(120000)
    expect(defaultPreferences(profile).salaryCurrency).toBe('GBP')
  })

  it('drops a salary with no usable currency and maps $ to USD', () => {
    expect(readProfile({ ...emptyProfile(), desiredSalary: 80_000, desiredSalaryCurrency: 'dollars' })?.desiredSalaryCurrency).toBe('USD')
    expect(readProfile({ ...emptyProfile(), desiredSalary: null, desiredSalaryCurrency: 'USD' })?.desiredSalaryCurrency).toBeNull()
  })

  it('skips onboarding questions when the resume already listed them', () => {
    const listed = { ...emptyProfile(), languages: ['English', 'French'], desiredSalary: 90_000, desiredSalaryCurrency: 'EUR' }
    expect(resumeSupplies(listed)).toEqual({ languages: true, salary: true })
    expect(onboardingNeedsLanguages(listed, [])).toBe(false)
    expect(onboardingNeedsSalary(listed, null, false)).toBe(false)
    expect(onboardingNeedsLanguages(emptyProfile(), [])).toBe(true)
    expect(onboardingNeedsSalary(emptyProfile(), null, false)).toBe(true)
    expect(onboardingNeedsSalary(emptyProfile(), null, true)).toBe(false)
    expect(onboardingNeedsLanguages(emptyProfile(), ['English'])).toBe(false)
  })
})
