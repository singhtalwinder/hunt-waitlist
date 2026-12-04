import { describe, expect, it } from 'vitest'
import { normalizeJobFacts, requiredLanguages, type RawJobFacts } from './job-facts'

describe('requiredLanguages', () => {
  it('keeps a language the posting requires, under one canonical name', () => {
    expect(requiredLanguages(['German'], 'Fluent German is required for daily contact with customers.')).toEqual(['german'])
    expect(requiredLanguages(['Chinese'], 'Fluent Mandarin required.')).toEqual(['mandarin'])
  })

  it('drops a language the posting calls optional', () => {
    expect(requiredLanguages(['Japanese'], 'We work in English. Japanese is a plus but not required.')).toEqual([])
    expect(requiredLanguages(['Korean'], 'Korean language skills are an advantage.')).toEqual([])
    expect(requiredLanguages(['Japanese'], '英語で業務を行います。日本語が話せると尚可。')).toEqual([])
    expect(requiredLanguages(['German'], 'Nice to have: German.')).toEqual([])
  })

  it('keeps a language that is required in one place even if another sentence calls it a bonus', () => {
    const text = 'Business-level Japanese is required for this role. Fluent Japanese-English translation experience is a plus.'
    expect(requiredLanguages(['Japanese'], text)).toEqual(['japanese'])
  })

  it('drops a language the posting never names and is not written in', () => {
    expect(requiredLanguages(['French'], 'Fluent Spanish required.')).toEqual([])
  })

  it('counts a posting written in a language as naming it, even when it never says so', () => {
    const jp = 'ソフトウェアエンジニアを募集しています。バックエンドの設計と開発をお任せします。チームで協力してプロダクトを成長させていただきます。'
    expect(requiredLanguages(['Japanese'], jp)).toEqual(['japanese'])
    const kr = '백엔드 개발자를 모집합니다. 서비스 설계와 개발을 담당하며 팀과 함께 제품을 성장시키는 역할을 맡게 됩니다. 경력자를 우대합니다.'
    expect(requiredLanguages(['Korean'], kr)).toEqual(['korean'])
  })

  it('reads the Korean word for "preferred" as optional', () => {
    expect(requiredLanguages(['English'], 'English proficiency 우대. 영어 가능자 우대합니다.')).toEqual([])
  })
})

describe('normalizeJobFacts languages', () => {
  const raw = (languages: string[]): RawJobFacts => ({
    roleFamily: 'engineering', seniority: 'mid', yearsMin: null, yearsMax: null, managesPeople: null, requiredSkills: [], niceSkills: [], education: null,
    visaSponsorship: 'unknown', visaEvidence: null, clearance: 'unknown', languages, travel: 'unknown', onCall: null, timezoneLimit: null, domain: null,
    summary: '', confidence: 'high',
  })

  it('stores only required languages', () => {
    expect(normalizeJobFacts(raw(['German', 'Japanese']), 'German is required. Japanese is a plus.').languages).toEqual(['german'])
  })
})
