import { describe, expect, it } from 'vitest'
import { emptyProfile, hasProfileContent, readProfile } from './profile'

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
