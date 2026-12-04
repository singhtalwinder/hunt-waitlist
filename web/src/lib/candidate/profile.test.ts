import { describe, expect, it } from 'vitest'
import {
  defaultPreferences,
  emptyProfile,
  hasProfileContent,
  normalizeLanguages,
  onboardingNeedsLanguages,
  onboardingNeedsSalary,
  readProfile,
  resumeSupplies,
} from './profile'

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
