import { describe, expect, it } from 'vitest'
import { aggregateCompanyFacts, companyFactsPrompt, normalizeCompanyFacts, type RawCompanyFacts } from './company-facts'
import { descriptionHash, languageNamed, normalizeJobFacts, quoteAppears, yearsMentioned, type RawJobFacts } from './job-facts'
import { mergeRoleFamily, mergeSeniority } from './merge'

const rawJob = (over: Partial<RawJobFacts> = {}): RawJobFacts => ({
  roleFamily: 'engineering',
  seniority: 'senior',
  yearsMin: 5,
  yearsMax: null,
  managesPeople: null,
  requiredSkills: ['Python'],
  niceSkills: [],
  education: null,
  visaSponsorship: 'unknown',
  visaEvidence: null,
  clearance: 'unknown',
  languages: [],
  travel: 'unknown',
  onCall: null,
  timezoneLimit: null,
  domain: null,
  summary: 'Builds backend services.',
  confidence: 'high',
  ...over,
})

const rawCompany = (over: Partial<RawCompanyFacts> = {}): RawCompanyFacts => ({
  industry: 'software_internet',
  companyType: 'startup',
  sizeBand: '51-200',
  foundedYear: 2019,
  ownership: 'private',
  businessModel: 'b2b',
  hqCountry: 'US',
  hqCity: 'San Francisco',
  confidence: 'high',
  ...over,
})

describe('quoteAppears', () => {
  it('ignores case, punctuation and spacing but not content', () => {
    const text = 'We are unable to sponsor visas.\nCandidates must be authorised to work in the US.'
    expect(quoteAppears('unable to sponsor visas', text)).toBe(true)
    expect(quoteAppears('Candidates MUST be authorised to work in the US', text)).toBe(true)
    expect(quoteAppears('we offer full visa sponsorship', text)).toBe(false)
  })

  it('rejects quotes too short to mean anything', () => {
    expect(quoteAppears('visa', 'We sponsor a visa.')).toBe(false)
  })
})

describe('normalizeJobFacts', () => {
  const description = 'Senior engineer. We are unable to sponsor visas for this role. 5+ years of Python.'

  it('keeps a visa answer that is backed by a real quote', () => {
    const facts = normalizeJobFacts(rawJob({ visaSponsorship: 'no', visaEvidence: 'unable to sponsor visas' }), description)
    expect(facts.visa_sponsorship).toBe('no')
    expect(facts.visa_evidence).toBe('unable to sponsor visas')
  })

  it('turns an unquoted or invented visa answer into unknown', () => {
    expect(normalizeJobFacts(rawJob({ visaSponsorship: 'yes', visaEvidence: null }), description).visa_sponsorship).toBe('unknown')
    const invented = normalizeJobFacts(rawJob({ visaSponsorship: 'yes', visaEvidence: 'we sponsor H-1B visas for all hires' }), description)
    expect(invented.visa_sponsorship).toBe('unknown')
    expect(invented.visa_evidence).toBeNull()
  })

  it('puts years in order, drops impossible ones, and moves a lone max into min', () => {
    const range = 'You have 3 to 8 years of experience.'
    expect(normalizeJobFacts(rawJob({ yearsMin: 8, yearsMax: 3 }), range)).toMatchObject({ years_min: 3, years_max: 8 })
    expect(normalizeJobFacts(rawJob({ yearsMin: 99, yearsMax: null }), 'Over 99 years of history.')).toMatchObject({ years_min: null })
    expect(normalizeJobFacts(rawJob({ yearsMin: null, yearsMax: 4 }), 'Up to 4 years in the field.')).toMatchObject({ years_min: 4, years_max: null })
    expect(normalizeJobFacts(rawJob({ yearsMin: 2, yearsMax: 2 }), '2 years of experience.')).toMatchObject({ years_min: 2, years_max: null })
  })

  it('drops years the posting never states', () => {
    expect(normalizeJobFacts(rawJob({ yearsMin: 7 }), 'Senior role. Strong Python skills. Five years of experience.').years_min).toBeNull()
    expect(normalizeJobFacts(rawJob({ yearsMin: 5 }), 'Senior role. Five years of experience.').years_min).toBe(5)
  })

  it('de-duplicates skills and lets required win over nice to have', () => {
    const facts = normalizeJobFacts(rawJob({ requiredSkills: ['Python', 'python', 'SQL'], niceSkills: ['SQL', 'Go'] }), description)
    expect(facts.required_skills).toEqual(['Python', 'SQL'])
    expect(facts.nice_skills).toEqual(['Go'])
  })
})

describe('descriptionHash', () => {
  it('is stable across whitespace changes and differs when the text changes', () => {
    const a = descriptionHash({ title: 'Nurse', description: 'Care for  patients.\n' })
    expect(descriptionHash({ title: 'Nurse', description: 'Care for patients.' })).toBe(a)
    expect(descriptionHash({ title: 'Nurse', description: 'Care for children.' })).not.toBe(a)
  })
})

describe('normalizeCompanyFacts', () => {
  const now = new Date('2026-11-30')

  it('drops a founding year in the future and a malformed country', () => {
    const facts = normalizeCompanyFacts(rawCompany({ foundedYear: 2031, hqCountry: 'USA' }), now)
    expect(facts.founded_year).toBeNull()
    expect(facts.hq_country).toBeNull()
  })

  it('upper-cases a valid country code', () => {
    expect(normalizeCompanyFacts(rawCompany({ hqCountry: 'gb' }), now).hq_country).toBe('GB')
  })

  it('does not call a decades-old company with thousands of staff a startup', () => {
    expect(normalizeCompanyFacts(rawCompany({ foundedYear: 1975, sizeBand: '10000+' }), now).company_type).toBe('enterprise')
    expect(normalizeCompanyFacts(rawCompany({ foundedYear: 2022, sizeBand: '11-50' }), now).company_type).toBe('startup')
  })
})

describe('companyFactsPrompt', () => {
  it('puts the homepage text in front of the model, and says so when there is none', () => {
    const withAbout = companyFactsPrompt({ name: 'Achieve', domain: 'achieve3000.com', about: 'Achieve3000 | Differentiated literacy for K-12' })
    expect(withAbout).toContain('Their website says:\nAchieve3000 | Differentiated literacy for K-12')
    expect(companyFactsPrompt({ name: 'Achieve', domain: 'achieve3000.com' })).toContain('could not be read')
  })
})

describe('aggregateCompanyFacts', () => {
  const now = new Date('2026-11-30')

  it('keeps facts every sample agrees on, with high confidence', () => {
    const facts = aggregateCompanyFacts([rawCompany(), rawCompany(), rawCompany()], now)
    expect(facts).toMatchObject({ company_type: 'startup', size_band: '51-200', founded_year: 2019, hq_country: 'US', hq_city: 'San Francisco', facts_confidence: 'high' })
  })

  it('drops specifics the samples disagree on, even when each sample claims high confidence', () => {
    const facts = aggregateCompanyFacts(
      [rawCompany({ foundedYear: 1888, hqCity: 'New York', sizeBand: '10000+' }), rawCompany({ foundedYear: 1999, hqCity: 'Boston', sizeBand: '10000+' }), rawCompany({ foundedYear: 2005, hqCity: 'Chicago', sizeBand: '1001-10000' })],
      now,
    )
    expect(facts.founded_year).toBeNull()
    expect(facts.hq_city).toBeNull()
    expect(facts.size_band).toBe('10000+')
    expect(facts.facts_confidence).not.toBe('high')
  })

  it('keeps a two-of-three majority but not as high confidence', () => {
    const facts = aggregateCompanyFacts([rawCompany(), rawCompany(), rawCompany({ foundedYear: 2010 })], now)
    expect(facts.founded_year).toBe(2019)
    expect(facts.facts_confidence).not.toBe('high')
  })

  it('reports low confidence when most samples say low, and falls back to other for industry', () => {
    const low = rawCompany({ confidence: 'low', sizeBand: null, foundedYear: null, ownership: null, hqCountry: null, hqCity: null })
    const facts = aggregateCompanyFacts([low, low, rawCompany({ industry: 'telecom' })], now)
    expect(facts.facts_confidence).toBe('low')
    expect(facts.size_band).toBeNull()
  })
})

describe('yearsMentioned', () => {
  it('reads digits, ranges, words and other languages', () => {
    expect([...yearsMentioned('5+ years of Python')]).toEqual([5])
    expect([...yearsMentioned('3-5 years experience')].sort()).toEqual([3, 5])
    expect([...yearsMentioned('a minimum of five (5) years')].sort()).toEqual([5])
    expect([...yearsMentioned('mindestens 3 Jahre Berufserfahrung')]).toEqual([3])
  })

  it('ignores numbers that are not experience', () => {
    expect(yearsMentioned('We were founded in 2015 and have 300 employees.').size).toBe(0)
  })
})

describe('explicit-only claims', () => {
  const text = 'Join our team. You will work with Python.'

  it('treats silence as unknown, not "none"', () => {
    const facts = normalizeJobFacts(rawJob({ clearance: 'none', travel: 'none', education: 'none' }), text)
    expect(facts).toMatchObject({ clearance: 'unknown', travel: 'unknown', education: null })
  })

  it('accepts none when the posting says so', () => {
    const facts = normalizeJobFacts(rawJob({ clearance: 'none', travel: 'none', education: 'none' }), 'No security clearance needed. No travel. No degree required.')
    expect(facts).toMatchObject({ clearance: 'none', travel: 'none', education: 'none' })
  })

  it('needs clearance words for "required" and travel words for any travel level', () => {
    expect(normalizeJobFacts(rawJob({ clearance: 'required' }), text).clearance).toBe('unknown')
    expect(normalizeJobFacts(rawJob({ clearance: 'required' }), 'Active TS/SCI clearance is required.').clearance).toBe('required')
    expect(normalizeJobFacts(rawJob({ travel: 'frequent' }), text).travel).toBe('unknown')
    expect(normalizeJobFacts(rawJob({ travel: 'frequent' }), 'Expect to travel 40% of the time.').travel).toBe('frequent')
  })

  it('drops on-call the posting never mentions', () => {
    expect(normalizeJobFacts(rawJob({ onCall: true }), text).on_call).toBeNull()
    expect(normalizeJobFacts(rawJob({ onCall: true }), 'Join the on-call rotation.').on_call).toBe(true)
  })
})

describe('languageNamed', () => {
  it('matches English or native names and rejects languages the text never names', () => {
    expect(languageNamed('German', 'Fließend Deutsch erforderlich')).toBe(true)
    expect(languageNamed('Spanish', 'Fluent Spanish a plus')).toBe(true)
    expect(languageNamed('French', 'Fluent Spanish a plus')).toBe(false)
  })

  it('keeps only named languages in normalised facts', () => {
    const facts = normalizeJobFacts(rawJob({ languages: ['German', 'Mandarin'] }), 'Verhandlungssicheres Deutsch.')
    expect(facts.languages).toEqual(['german'])
  })
})

describe('merge policies', () => {
  it('lets a title-stated level win and the model fill the gaps', () => {
    expect(mergeSeniority('senior', 'mid')).toBe('senior')
    expect(mergeSeniority(null, 'mid')).toBe('mid')
    expect(mergeSeniority('senior', 'mid', 'model')).toBe('mid')
    expect(mergeSeniority('senior', 'mid', 'rules')).toBe('senior')
  })

  it('keeps a rule family but replaces "other"', () => {
    expect(mergeRoleFamily('sales', 'engineering')).toBe('sales')
    expect(mergeRoleFamily('other', 'engineering')).toBe('engineering')
    expect(mergeRoleFamily(null, 'finance')).toBe('finance')
    expect(mergeRoleFamily('sales', 'engineering', 'model')).toBe('engineering')
  })
})

describe('native language names', () => {
  it('recognises languages by their native spelling', () => {
    expect(languageNamed('korean', '한국어 능통자')).toBe(true)
    expect(languageNamed('cantonese', '廣東話必須')).toBe(true)
    expect(languageNamed('hindi', 'हिन्दी आवश्यक')).toBe(true)
    expect(languageNamed('arabic', 'العربية مطلوبة')).toBe(true)
    expect(languageNamed('thai', 'ใช้ภาษาไทย')).toBe(true)
    expect(languageNamed('japanese', '日本語必須')).toBe(true)
    expect(languageNamed('mandarin', '普通話優先')).toBe(true)
    expect(languageNamed('russian', 'требуется русский')).toBe(true)
    expect(languageNamed('turkish', 'Türkçe şart')).toBe(true)
    expect(languageNamed('korean', 'Fluent Spanish required')).toBe(false)
  })
})
