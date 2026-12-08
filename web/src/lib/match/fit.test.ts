import { describe, expect, it } from 'vitest'
import { emptyProfile, type ResumeProfile } from '@/lib/candidate/profile'
import { isThinProfile, missingCredentials, requiredCoverage, resumeEvidence, strongBlockers } from './fit'

const accountant: ResumeProfile = {
  ...emptyProfile(),
  headline: 'Finance manager, 9 years, public sector budgeting and reporting',
  summary: 'Leads budgeting, financial reporting and audit readiness for a county government.',
  skills: ['Budgeting', 'Financial reporting', 'Excel', 'GAAP', 'Variance analysis'],
  experience: [{ title: 'Finance Manager', company: 'County of Orange', start: '2018', end: null, highlights: ['Prepared the annual budget', 'Closed the books monthly'] }],
  education: [{ school: 'State University', degree: 'BS Accounting', start: null, end: null }],
}
const evidence = resumeEvidence(accountant)

describe('missingCredentials', () => {
  it('flags a licence the posting requires and the resume does not show', () => {
    expect(missingCredentials(['CPA', 'US GAAP', 'SEC reporting'], evidence)).toEqual([{ id: 'CPA', licence: true }])
    expect(missingCredentials(['Series 7', 'Series 63'], evidence)).toEqual([{ id: 'FINRA licence', licence: true }])
    expect(missingCredentials(['Registered Nurse license', 'Home Health'], evidence)).toEqual([{ id: 'nursing licence', licence: true }])
  })
  it('is met by the credential or the work that comes with it', () => {
    expect(missingCredentials(['CPA'], `${evidence} cpa licensed in california`)).toEqual([])
    expect(missingCredentials(['Chartered Accountant'.replace('Chartered Accountant', 'CPA')], `${evidence} chartered accountant (icai)`)).toEqual([])
  })
  it('treats a bonus or an equivalent as no requirement, and ignores the CPA of media buying', () => {
    expect(missingCredentials(['CPA preferred', 'CPA or equivalent'], evidence)).toEqual([])
    expect(missingCredentials(['Buying methods (CPM, CPC, CPE, CPA)'], evidence)).toEqual([])
  })
  it('lowers a certification to a stretch rather than ruling the job out', () => {
    expect(missingCredentials(['PMP', 'Agile'], evidence)).toEqual([{ id: 'PMP', licence: false }])
  })
  it('applies nothing to a resume too thin to say', () => {
    expect(missingCredentials(['CPA'], 'finance')).toEqual([])
    expect(missingCredentials(['CPA'], '')).toEqual([])
  })
})

describe('requiredCoverage', () => {
  const techEvidence = resumeEvidence({
    ...accountant,
    headline: 'Backend engineer, 8 years, C# and .NET services on Azure',
    summary: 'Builds and runs payment services in C# on .NET with SQL Server and Azure DevOps. '.repeat(2),
    skills: ['C#', '.NET', 'SQL Server', 'Azure', 'REST APIs'],
    experience: [{ title: 'Senior Software Engineer', company: 'Acme', start: '2017', end: null, highlights: ['Designed REST APIs', 'Migrated services to Azure'] }],
  })
  it('sees most of a matching stack and little of another', () => {
    expect(requiredCoverage(['C#', '.NET Core', 'Azure', 'SQL Server', 'REST'], techEvidence)?.ratio).toBeGreaterThanOrEqual(0.8)
    const java = requiredCoverage(['Java', 'Spring Boot', 'Kafka', 'Kubernetes', 'AWS'], techEvidence)
    expect(java?.ratio).toBeLessThan(0.35)
    expect(java?.missing).toContain('Java')
  })
  it('does not read Java into JavaScript', () => {
    const js = resumeEvidence({ ...accountant, skills: ['JavaScript', 'React', 'Node', 'CSS'], summary: 'Front-end developer building web apps with JavaScript and React for several years each.' })
    expect(requiredCoverage(['Java', 'Spring', 'Hibernate', 'Maven'], js)?.covered).toBe(0)
  })
  it('judges nothing from a short list', () => {
    expect(requiredCoverage(['Excel', 'GAAP'], evidence)).toBeNull()
  })
})

describe('strongBlockers', () => {
  const who = { evidence, yearsExperience: 9 }
  it('names what stands between a job and "strong"', () => {
    expect(strongBlockers({ job_facts: { years_min: 12, required_skills: [] } }, who)).toEqual(['asks 12+ years'])
    expect(strongBlockers({ job_facts: { years_min: 5, required_skills: ['CPA'] } }, who)).toEqual(['requires CPA'])
  })
  it('lets a job with nothing in the way through, and one nobody read', () => {
    expect(strongBlockers({ job_facts: { years_min: 5, required_skills: ['Budgeting', 'Excel', 'GAAP', 'Variance analysis'] } }, who)).toEqual([])
    expect(strongBlockers({ job_facts: null }, who)).toEqual([])
  })
})

describe('isThinProfile', () => {
  const none = { experience: [], skills: [] as string[] }
  it('is a profile with no history, almost no skills and no target role', () => {
    expect(isThinProfile(none, { targetRoles: [] })).toBe(true)
    expect(isThinProfile(none, { targetRoles: ['Analyst'] })).toBe(false)
    expect(isThinProfile({ ...none, skills: ['a', 'b', 'c'] }, { targetRoles: [] })).toBe(false)
    expect(isThinProfile(accountant, { targetRoles: [] })).toBe(false)
  })
  it('is never a fresh graduate, who has no history by definition', () => {
    expect(isThinProfile(none, { targetRoles: [], freshGraduate: true })).toBe(false)
  })
})

describe('strongBlockers on years', () => {
  const who = { evidence: resumeEvidence(accountant), yearsExperience: 5 }
  const job = (years_min: number | null, years_max: number | null = null) => ({ job_facts: { required_skills: [], years_min, years_max } })
  it('lets a year over through, and flags more than that', () => {
    expect(strongBlockers(job(6), who)).toEqual([])
    expect(strongBlockers(job(7), who)[0]).toMatch(/7\+ years/)
  })
  it('flags a posting aimed well below their experience', () => {
    expect(strongBlockers(job(null, 1), who)[0]).toMatch(/1 years or fewer/)
    expect(strongBlockers(job(null, 3), who)).toEqual([])
  })
})
