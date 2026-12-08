import { describe, expect, it } from 'vitest'
import { defaultPreferences, emptyProfile } from '@/lib/candidate/profile'
import type { CandidateContext } from './context'
import { resumeEvidence } from './fit'
import { decide, type Candidate, type JobRow } from './match'
import { excerpt, factsLine } from './rank'
import { candidateSignals } from './signals'

const profile = {
  ...emptyProfile(),
  headline: 'Finance manager with nine years in budgeting and reporting',
  summary: 'Leads budgeting, financial reporting and audit readiness for a county government, with a focus on grants and variance analysis.',
  skills: ['Budgeting', 'Financial reporting', 'Excel', 'GAAP'],
  yearsExperience: 9,
  experience: [{ title: 'Finance Manager', company: 'County', start: '2018', end: null, highlights: ['Prepared the annual budget'] }],
}
const ctx = (over: Partial<CandidateContext> = {}): CandidateContext => ({
  profile,
  prefs: defaultPreferences(profile),
  matchPrefs: defaultPreferences(profile),
  families: [],
  seniorities: [],
  who: candidateSignals({ languages: [], homeCountry: 'US', sponsorship: null, yearsExperience: 9, evidence: resumeEvidence(profile) }),
  thin: false,
  ...over,
})
let n = 0
const cand = (over: { company?: string; facts?: object | null; score?: number } = {}): Candidate => {
  n += 1
  const facts = over.facts === undefined ? { languages: [], timezone_limit: null, visa_sponsorship: null, required_skills: [], years_min: 3 } : over.facts
  return {
    job: { id: `j${n}`, company_id: over.company ?? `c${n}`, title: 'Finance Manager', job_facts: facts } as unknown as JobRow,
    heuristic: { score: over.score ?? 75, verdict: 'strong', explanation: {} as never },
    unread: facts === null,
  }
}
const judged = (...cs: Candidate[]) => new Map(cs.map((c) => [c.job.id, { score: 85, verdict: 'strong' as const }]))
const verdicts = (cs: Candidate[], c: CandidateContext = ctx(), opts = {}) => decide(c, cs, judged(...cs), opts).map((d) => d.verdict)

describe('decide', () => {
  it('keeps a job the model judged strong, the posting was read for, and nothing is missing', () => {
    const a = cand()
    expect(verdicts([a])).toEqual(['strong'])
  })
  it('never calls a job strong on the rules alone, or when the posting was never read', () => {
    const a = cand()
    const b = cand({ facts: null })
    const d = decide(ctx(), [a, b], new Map([[b.job.id, { score: 90, verdict: 'strong' }]]))
    expect(d.map((x) => x.verdict)).toEqual(['stretch', 'stretch'])
    expect(d[0].held).toBe('not judged by the model')
    expect(d[1].held).toBe('posting not read')
    expect(d[1].score).toBeLessThanOrEqual(69)
  })
  it('holds a job at stretch when it asks for more years or a licence they lack', () => {
    const years = cand({ facts: { languages: [], timezone_limit: null, visa_sponsorship: null, required_skills: [], years_min: 12 } })
    const cpa = cand({ facts: { languages: [], timezone_limit: null, visa_sponsorship: null, required_skills: ['PMP'], years_min: 3 } })
    expect(verdicts([years, cpa])).toEqual(['stretch', 'stretch'])
  })
  it('does not call anything strong on a profile with nothing on it', () => {
    expect(verdicts([cand()], ctx({ thin: true }))).toEqual(['stretch'])
  })
  it('lets a run add only so many strong matches, and only a few from one employer', () => {
    const many = Array.from({ length: 6 }, () => cand())
    expect(verdicts(many, ctx(), { strongCap: 4 }).filter((v) => v === 'strong')).toHaveLength(4)
    const bank = Array.from({ length: 6 }, () => cand({ company: 'bank' }))
    const out = verdicts(bank)
    expect(out.filter((v) => v !== 'skip')).toHaveLength(3)
  })
})


describe('what the judge reads of a posting', () => {
  it('states the years, the must-haves and the credentials as facts', () => {
    const line = factsLine({ yearsMin: 5, yearsMax: 8, requiredSkills: ['CPA', 'GAAP'], niceSkills: [], education: 'bachelors', managesPeople: false, clearance: null, travel: null, onCall: null, summary: 'Controller for a SaaS firm.' })
    expect(line).toContain('asks 5-8 years')
    expect(line).toContain('requires CPA, GAAP')
    expect(line).toContain('no direct reports')
    expect(factsLine(null)).toBe('')
  })
  it('reads the requirements when they sit past the company boilerplate', () => {
    const text = `${'We are a great company with a long history. '.repeat(60)} Requirements: 7+ years of Kubernetes. ${'More text. '.repeat(80)}`
    const out = excerpt(text)
    expect(out).toContain('7+ years of Kubernetes')
    expect(out.length).toBeLessThan(1900)
    expect(excerpt('Short posting.')).toBe('Short posting.')
  })
})
