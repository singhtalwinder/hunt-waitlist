import { describe, expect, it } from 'vitest'
import { canonicalLanguage, canonicalLanguages, scriptLanguages } from '@/lib/languages'
import { defaultPreferences } from '@/lib/candidate/profile'
import { passesHardFilters, withFacts, type MatchableJob } from './score'
import { candidateSignals, candidateUtcRange, clockGap, jobUtcRange, locationZoneGap, missingLanguages, parseTimezoneLimit, passesSignals, SAME_ZONE_GAP_HOURS, zoneGap, type JobSignals } from './signals'

const NOW = new Date('2026-12-04T12:00:00Z')

describe('canonicalLanguage', () => {
  it('reduces the many ways of naming a language to one key', () => {
    expect(canonicalLanguage('Chinese')).toBe('mandarin')
    expect(canonicalLanguage('Mandarin Chinese')).toBe('mandarin')
    expect(canonicalLanguage('中文')).toBe('mandarin')
    expect(canonicalLanguage('Filipino')).toBe('tagalog')
    expect(canonicalLanguage('Japanese (N2)')).toBe('japanese')
    expect(canonicalLanguage('Deutsch')).toBe('german')
    expect(canonicalLanguage('  ')).toBe('')
    expect(canonicalLanguages(['German', 'german', 'Chinese', 'Mandarin', ''])).toEqual(['german', 'mandarin'])
  })

  it('recognises the language a posting is written in from its script', () => {
    const jp = 'ソフトウェアエンジニアを募集しています。バックエンドの設計と開発をお任せします。チームで協力してプロダクトを成長させていただきます。'
    expect(scriptLanguages(jp)).toContain('japanese')
    const kr = '백엔드 개발자를 모집합니다. 서비스 설계와 개발을 담당하며 팀과 함께 제품을 성장시키는 역할을 맡게 됩니다. 경력자를 우대합니다.'
    expect(scriptLanguages(kr)).toContain('korean')
    expect(scriptLanguages('We are hiring a backend engineer to design and build services together with a small friendly team.')).toEqual([])
    // A few characters of another script in an English posting prove nothing.
    expect(scriptLanguages('Our Tokyo office (東京オフィス) is hiring a backend engineer to design and build services with a small team.')).toEqual([])
  })
})

describe('parseTimezoneLimit', () => {
  it.each([
    ['US Eastern', -5, -4],
    ['Must overlap with US Pacific hours', -8, -7],
    ['US time zones', -8, -4],
    ['UTC+8', 8, 8],
    ['GMT-5 to GMT-8', -8, -5],
    ['UTC+5:30', 5.5, 5.5],
    ['European time zones', 0, 3],
    ['CET', 1, 2],
    ['Eastern Europe', 2, 3],
    ['EMEA', 0, 4],
    ['APAC', 5.5, 13],
    ['Singapore time', 8, 8],
    ['JST', 9, 9],
    ['EST or PST', -8, -4],
    ['Within Australian Eastern time', 10, 11],
  ])('%s', (text, lo, hi) => {
    expect(parseTimezoneLimit(text)).toEqual([lo, hi])
  })

  it('says nothing for text without a zone, and does not read ordinary words as zones', () => {
    expect(parseTimezoneLimit(null)).toBeNull()
    expect(parseTimezoneLimit('flexible hours')).toBeNull()
    expect(parseTimezoneLimit('Le poste est ouvert, cet été')).toBeNull()
    expect(parseTimezoneLimit('Ist eine Teilzeitstelle möglich?')).toBeNull()
  })

  it('does not read "Eastern Europe" as US Eastern, nor Asia-based CST as US Central', () => {
    expect(parseTimezoneLimit('Eastern Europe')).toEqual([2, 3])
    expect(parseTimezoneLimit('9am-6pm CST, Shanghai office')).toBeNull()
    expect(parseTimezoneLimit('9am-6pm CST')).toEqual([-6, -5])
  })
})

describe('candidateUtcRange', () => {
  it('uses one offset for a small country and a span for a wide one', () => {
    expect(candidateUtcRange('SG', NOW)).toEqual([8, 8])
    expect(candidateUtcRange('IN', NOW)).toEqual([5.5, 5.5])
    expect(candidateUtcRange('JP', NOW)).toEqual([9, 9])
    expect(candidateUtcRange('US', NOW)).toEqual([-8, -5])
    expect(candidateUtcRange('GB', NOW)?.[0]).toBe(0)
  })

  it('has no opinion about a country it cannot place', () => {
    expect(candidateUtcRange(null, NOW)).toBeNull()
    expect(candidateUtcRange('OTHER', NOW)).toBeNull()
    expect(candidateUtcRange('RU', NOW)).toBeNull()
  })

  it('measures the gap between two ranges', () => {
    expect(zoneGap([8, 8], [-8, -4])).toBe(12)
    expect(zoneGap([-8, -5], [-8, -4])).toBe(0)
    expect(zoneGap([5.5, 5.5], [1, 2])).toBe(3.5)
  })

  it('takes the short way around the clock, so Pacific and East Asia are 8 hours not 16', () => {
    expect(clockGap([8, 8], [-8, -7])).toBe(8)
    expect(clockGap([8, 8], [-5, -4])).toBe(11)
    expect(clockGap([1, 1], [0, 1])).toBe(0)
    expect(clockGap([8, 8], [8, 8])).toBe(0)
  })
})

describe('jobUtcRange', () => {
  it('prefers the posting’s own hours, then the countries it names, then a region-wide remote scope', () => {
    expect(jobUtcRange({ workplace: 'remote', countries: ['US'], job_facts: { timezone_limit: 'US Eastern' } }, NOW)).toEqual([-5, -4])
    expect(jobUtcRange({ workplace: 'remote', countries: ['US'] }, NOW)).toEqual([-8, -5])
    expect(jobUtcRange({ workplace: 'remote', countries: [], remote_scope: 'us' }, NOW)).toEqual([-8, -4])
    expect(jobUtcRange({ workplace: 'remote', countries: [], remote_scope: 'global' }, NOW)).toBeNull()
    expect(jobUtcRange({ workplace: 'remote', countries: [] }, NOW)).toBeNull()
  })
})

describe('missingLanguages with free-text requirements', () => {
  it('reads "fluent English" as English, which everyone is assumed to have', () => {
    expect(missingLanguages(['fluent english', 'c1 english', 'englisch'], ['spanish'])).toEqual([])
  })
  it('is met by any language it names', () => {
    expect(missingLanguages(['english/french'], ['spanish'])).toEqual([])
    expect(missingLanguages(['german/french'], ['spanish'])).toEqual(['german'])
    expect(missingLanguages(['german/french'], ['spanish', 'french'])).toEqual([])
  })
  it('drops on a named language they lack, in the language of the posting too', () => {
    expect(missingLanguages(['sehr gute Deutschkenntnisse'], ['english'])).toEqual(['german'])
    expect(missingLanguages(['sehr gute Deutschkenntnisse'], ['English', 'German'])).toEqual([])
  })
  it('rules no one out for a requirement that names no language', () => {
    expect(missingLanguages(['local language'], ['english'])).toEqual([])
  })
})

describe('missingLanguages', () => {
  it('reports required languages the candidate does not speak, ignoring English', () => {
    expect(missingLanguages(['japanese'], ['english'])).toEqual(['japanese'])
    expect(missingLanguages(['japanese', 'english'], ['japanese'])).toEqual([])
    expect(missingLanguages(['Chinese'], ['mandarin'])).toEqual([])
  })

  it('does not filter anyone who never said what they speak', () => {
    expect(missingLanguages(['japanese'], [])).toEqual([])
    expect(missingLanguages([], ['english'])).toEqual([])
    expect(missingLanguages(null, ['english'])).toEqual([])
  })
})

const facts = (over: Partial<JobSignals> = {}): JobSignals => ({ languages: [], timezone_limit: null, visa_sponsorship: 'unknown', ...over })
const who = (over: Partial<Parameters<typeof candidateSignals>[0]> = {}) =>
  candidateSignals({ languages: ['English', 'Mandarin'], homeCountry: 'SG', sponsorship: 'no', ...over }, NOW)

describe('passesSignals', () => {
  const remote = { workplace: 'remote' as const, countries: [] as string[] }

  it('lets everything through when the posting has not been read or the candidate is unknown', () => {
    expect(passesSignals({ ...remote }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: facts({ languages: ['japanese'] }) }, undefined)).toBe(true)
  })

  it('rules out a role that requires a language the candidate did not list', () => {
    expect(passesSignals({ ...remote, job_facts: facts({ languages: ['japanese'] }) }, who())).toBe(false)
    expect(passesSignals({ ...remote, job_facts: facts({ languages: ['mandarin'] }) }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: facts({ languages: ['english'] }) }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: facts({ languages: ['japanese'] }) }, who({ languages: [] }))).toBe(true)
  })

  it('never rules a role out for its hours, only reports how far they are', () => {
    const us = facts({ timezone_limit: 'Must overlap with US Eastern hours' })
    expect(passesSignals({ ...remote, job_facts: us }, who())).toBe(true)
    expect(locationZoneGap({ ...remote, job_facts: us }, who())).toBeGreaterThan(SAME_ZONE_GAP_HOURS)
    expect(passesSignals({ workplace: 'onsite', countries: ['SG'], job_facts: us }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: us }, who({ homeCountry: 'US' }))).toBe(true)
    expect(passesSignals({ ...remote, job_facts: facts({ timezone_limit: 'APAC' }) }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: facts({ timezone_limit: 'flexible' }) }, who())).toBe(true)
    expect(passesSignals({ ...remote, job_facts: us }, who({ homeCountry: null }))).toBe(true)
  })

  it('sees a remote SF/NY role as 8 hours from Hong Kong even when the posting never named a timezone', () => {
    const hk = who({ homeCountry: 'HK' })
    expect(passesSignals({ workplace: 'remote', countries: ['US'] }, hk)).toBe(true)
    expect(locationZoneGap({ workplace: 'remote', countries: [], remote_scope: 'us' }, hk, NOW)).toBeGreaterThan(SAME_ZONE_GAP_HOURS)
    expect(passesSignals({ workplace: 'onsite', countries: ['US'] }, hk)).toBe(true)
    expect(passesSignals({ workplace: 'hybrid', countries: ['US'] }, hk)).toBe(true)
    expect(passesSignals({ workplace: 'remote', countries: [] }, hk)).toBe(true)
    expect(locationZoneGap({ workplace: 'remote', countries: ['US'] }, hk, NOW)).toBe(8)
  })

  it('keeps remote roles a few hours away, including ones with no location at all', () => {
    const ng = who({ homeCountry: 'NG' })
    expect(passesSignals({ workplace: 'remote', countries: ['GB'] }, ng)).toBe(true)
    expect(passesSignals({ workplace: 'remote', countries: ['IN'] }, ng)).toBe(true)
    expect(passesSignals({ workplace: 'remote', countries: ['EG'] }, ng)).toBe(true)
    expect(locationZoneGap({ workplace: 'remote', countries: ['GB'] }, ng, NOW)).toBe(1)
  })

  it('applies a "no sponsorship" statement only to people who need sponsorship, and not in their own country', () => {
    const no = facts({ visa_sponsorship: 'no' })
    const needs = who({ sponsorship: 'yes' })
    expect(passesSignals({ workplace: 'onsite', countries: ['US'], job_facts: no }, needs)).toBe(false)
    expect(passesSignals({ workplace: 'onsite', countries: ['US'], job_facts: no }, who())).toBe(true)
    expect(passesSignals({ workplace: 'onsite', countries: ['SG'], job_facts: no }, needs)).toBe(true)
    expect(passesSignals({ workplace: 'remote', countries: [], job_facts: no }, needs)).toBe(true)
    expect(passesSignals({ workplace: 'remote', countries: ['US'], job_facts: no }, needs)).toBe(false)
    expect(passesSignals({ workplace: 'onsite', countries: ['US'], job_facts: facts({ visa_sponsorship: 'yes' }) }, needs)).toBe(true)
  })
})

describe('hard filters with posting facts', () => {
  const job = (over: Partial<MatchableJob> = {}): MatchableJob => ({
    id: 'j', title: 'バックエンドエンジニア', company_id: 'c', role_family: 'other', seniority: null, skills: [], regions: ['other'],
    remote_scope: null, workplace: 'onsite', countries: ['JP'], employment_type: 'full_time', salary_min: null, salary_max: null, salary_currency: null, ...over,
  })
  const prefs = { ...defaultPreferences(), workCountries: ['JP'], regions: ['other' as const], roleFamilies: ['engineering' as const] }

  it('fills the level and kind of work in from the posting where the title rules could not', () => {
    const read = job({ job_facts: facts({ confidence: 'high', ...{ role_family: 'engineering', seniority: 'senior' } }) })
    expect(withFacts(read)).toMatchObject({ role_family: 'engineering', seniority: 'senior' })
    expect(withFacts(job({ role_family: 'sales', job_facts: facts({ role_family: 'engineering' }) })).role_family).toBe('sales')
    expect(withFacts(job({ job_facts: facts({ role_family: 'engineering', confidence: 'low' }) })).role_family).toBe('other')
  })

  it('drops a Japanese-language role for someone who does not speak Japanese, keeps it for someone who does', () => {
    const j = withFacts(job({ job_facts: facts({ languages: ['japanese'], role_family: 'engineering', confidence: 'high' }) }))
    expect(passesHardFilters(j, prefs, undefined, who({ languages: ['English'], homeCountry: 'JP' }))).toBe(false)
    expect(passesHardFilters(j, prefs, undefined, who({ languages: ['English', 'Japanese'], homeCountry: 'JP' }))).toBe(true)
    expect(passesHardFilters(j, prefs)).toBe(true)
    // The first time zone lookup loads Intl data, which can take seconds on a busy machine.
  }, 30_000)
})
