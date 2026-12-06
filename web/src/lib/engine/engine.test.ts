import { describe, expect, it } from 'vitest'
import { jobContentHash, planDiff, type ExistingJob } from './diff'
import { backoffHours, BLOCKED_RETRY_HOURS, MAX_BACKOFF_HOURS, nextHealth } from './health'
import { normalizeEmploymentType } from './normalize'
import { errorClassForStatus, parseRetryAfter, toScrapeError } from './errors'
import { retryWaitMs } from './http'
import { decideDelist, redirectedToListing } from './verify'
import type { ExtractedJob } from './types'
import { isFreshJob, MAX_JOB_AGE_DAYS } from './validate'

function job(n: number, overrides: Partial<ExtractedJob> = {}): ExtractedJob {
  return {
    externalId: `ext-${n}`,
    url: `https://acme.com/jobs/${n}`,
    applyUrl: null,
    title: `Software Engineer ${n}`,
    description: 'Build things',
    department: null,
    location: 'London',
    workplace: 'hybrid',
    employmentType: null,
    postedAt: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    countryCodes: ['GB'],
    ...overrides,
  }
}

function stored(n: number, status = 'active', overrides: Partial<ExtractedJob> = {}): ExistingJob {
  const j = job(n, overrides)
  return { id: `id-${n}`, external_id: j.externalId, url: j.url, content_hash: jobContentHash(j), status }
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

describe('planDiff delist guard', () => {
  it('treats an empty result as suspect when jobs are on record and touches nothing', () => {
    const plan = planDiff({ existing: range(5).map((n) => stored(n)), incoming: [], complete: true, authoritative: true, lastGoodCount: 5 })
    expect(plan.status).toBe('suspect_empty')
    expect(plan.missingIds).toEqual([])
    expect(plan.inserts).toEqual([])
    expect(plan.seenIds).toEqual([])
  })

  it('treats an empty scraped page as suspect even with no history, but trusts an empty ATS board', () => {
    expect(planDiff({ existing: [], incoming: [], complete: true, authoritative: false, lastGoodCount: null }).status).toBe('suspect_empty')
    expect(planDiff({ existing: [], incoming: [], complete: true, authoritative: true, lastGoodCount: null }).status).toBe('unchanged')
  })

  it('flags a drop of more than half as sanity_drop: upserts what it saw, strikes nothing', () => {
    const existing = range(40).map((n) => stored(n))
    const incoming = [...range(10).map((n) => job(n)), job(99)]
    const plan = planDiff({ existing, incoming, complete: true, authoritative: true, lastGoodCount: 40 })
    expect(plan.status).toBe('sanity_drop')
    expect(plan.guard).toBe('drop')
    expect(plan.missingIds).toEqual([])
    expect(plan.inserts.map((j) => j.externalId)).toEqual(['ext-99'])
    expect(plan.seenIds).toHaveLength(10)
  })

  it('uses the last good count as the baseline even if live jobs already shrank', () => {
    const plan = planDiff({ existing: range(8).map((n) => stored(n)), incoming: range(8).map((n) => job(n)).slice(0, 6), complete: true, authoritative: true, lastGoodCount: 30 })
    expect(plan.status).toBe('sanity_drop')
  })

  it('accepts a drop once it has been confirmed across runs', () => {
    const existing = range(40).map((n) => stored(n))
    const plan = planDiff({ existing, incoming: range(10).map((n) => job(n)), complete: true, authoritative: true, lastGoodCount: 40, acceptDrop: true })
    expect(plan.status).toBe('success')
    expect(plan.missingIds).toHaveLength(30)
  })

  it('ignores drops on small boards', () => {
    const plan = planDiff({ existing: range(4).map((n) => stored(n)), incoming: [job(1)], complete: true, authoritative: true, lastGoodCount: 4 })
    expect(plan.status).toBe('success')
    expect(plan.missingIds).toEqual(['id-2', 'id-3', 'id-4'])
  })

  it('never strikes jobs from a partial list', () => {
    const plan = planDiff({ existing: range(20).map((n) => stored(n)), incoming: range(15).map((n) => job(n)), complete: false, authoritative: true, lastGoodCount: 20 })
    expect(plan.guard).toBe('partial')
    expect(plan.missingIds).toEqual([])
  })

  it('strikes only active or pending jobs that disappeared from a complete list', () => {
    const existing = [...range(10).map((n) => stored(n)), stored(11, 'closed'), stored(12, 'pending_delist')]
    const plan = planDiff({ existing, incoming: range(9).map((n) => job(n)), complete: true, authoritative: true, lastGoodCount: 10 })
    expect(plan.missingIds.sort()).toEqual(['id-10', 'id-12'])
  })

  it('detects content changes and reports unchanged when nothing moved', () => {
    const existing = range(3).map((n) => stored(n))
    expect(planDiff({ existing, incoming: range(3).map((n) => job(n)), complete: true, authoritative: true, lastGoodCount: 3 }).status).toBe('unchanged')
    const changed = planDiff({ existing, incoming: [job(1, { title: 'Senior Software Engineer 1' }), job(2), job(3)], complete: true, authoritative: true, lastGoodCount: 3 })
    expect(changed.status).toBe('success')
    expect(changed.updates.map((u) => u.id)).toEqual(['id-1'])
  })

  it('reopens a closed job that reappears', () => {
    const plan = planDiff({ existing: [stored(1, 'closed'), stored(2)], incoming: [job(1), job(2)], complete: true, authoritative: true, lastGoodCount: 2 })
    expect(plan.status).toBe('success')
    expect(plan.seenIds).toContain('id-1')
    expect(plan.inserts).toEqual([])
  })

  it('matches by URL when the source has no external ids', () => {
    const existing = [{ ...stored(1), external_id: null, url: 'https://www.acme.com/jobs/1/' }]
    const plan = planDiff({ existing, incoming: [job(1, { externalId: null })], complete: true, authoritative: false, lastGoodCount: 1 })
    expect(plan.inserts).toEqual([])
    expect(plan.seenIds).toEqual(['id-1'])
  })
})

describe('isFreshJob', () => {
  const now = Date.parse('2026-11-29T00:00:00.000Z')

  it('keeps undated and unparseable jobs', () => {
    expect(isFreshJob(null, now)).toBe(true)
    expect(isFreshJob(undefined, now)).toBe(true)
    expect(isFreshJob('not-a-date', now)).toBe(true)
  })

  it('keeps jobs posted within 56 days', () => {
    expect(isFreshJob('2026-11-15T00:00:00.000Z', now)).toBe(true)
    expect(isFreshJob('2026-10-15T00:00:00.000Z', now)).toBe(true)
    expect(isFreshJob(new Date(now).toISOString(), now)).toBe(true)
  })

  it('drops jobs older than 56 days', () => {
    expect(isFreshJob('2017-01-01T00:00:00.000Z', now)).toBe(false)
    expect(isFreshJob('2026-10-03T00:00:00.000Z', now)).toBe(false)
    expect(isFreshJob('2026-09-01T00:00:00.000Z', now)).toBe(false)
  })

  it('keeps jobs exactly at the 56-day boundary', () => {
    expect(isFreshJob(new Date(now - MAX_JOB_AGE_DAYS * 864e5).toISOString(), now)).toBe(true)
    expect(isFreshJob(new Date(now - MAX_JOB_AGE_DAYS * 864e5 - 1).toISOString(), now)).toBe(false)
  })
})

describe('health transitions', () => {
  const healthy = { health: 'healthy' as const, consecutiveFailures: 0, intervalHours: 24 }

  it('recovers fully on success', () => {
    expect(nextHealth({ ...healthy, health: 'broken', consecutiveFailures: 5 }, { kind: 'ok' })).toEqual({
      health: 'healthy',
      consecutiveFailures: 0,
      nextScrapeInHours: 24,
      needsRedetect: false,
    })
  })

  it('degrades, then breaks after three failures and asks for re-detection once', () => {
    const one = nextHealth(healthy, { kind: 'error', errorClass: 'network' })
    expect(one.health).toBe('degraded')
    const two = nextHealth({ ...healthy, health: one.health, consecutiveFailures: 1 }, { kind: 'error', errorClass: 'http_5xx' })
    expect(two.health).toBe('degraded')
    const three = nextHealth({ ...healthy, health: two.health, consecutiveFailures: 2 }, { kind: 'error', errorClass: 'http_5xx' })
    expect(three).toMatchObject({ health: 'broken', needsRedetect: true })
    const four = nextHealth({ ...healthy, health: 'broken', consecutiveFailures: 3 }, { kind: 'error', errorClass: 'http_5xx' })
    expect(four.needsRedetect).toBe(false)
  })

  it('breaks faster when the recipe itself is wrong', () => {
    const t = nextHealth({ ...healthy, health: 'degraded', consecutiveFailures: 1 }, { kind: 'error', errorClass: 'config' })
    expect(t).toMatchObject({ health: 'broken', needsRedetect: true })
  })

  it('pauses after ten failures', () => {
    expect(nextHealth({ ...healthy, health: 'broken', consecutiveFailures: 9 }, { kind: 'error', errorClass: 'blocked' }).health).toBe('paused')
  })

  it('does not hold an IP block on a shared ATS host against the company', () => {
    const state = { health: 'healthy' as const, consecutiveFailures: 2, intervalHours: 24 }
    const t = nextHealth(state, { kind: 'error', errorClass: 'blocked', hostWide: true })
    expect(t).toEqual({ health: 'healthy', consecutiveFailures: 2, nextScrapeInHours: BLOCKED_RETRY_HOURS, needsRedetect: false })
    const broken = nextHealth({ ...state, health: 'broken', consecutiveFailures: 9 }, { kind: 'error', errorClass: 'blocked', hostWide: true })
    expect(broken).toMatchObject({ health: 'broken', consecutiveFailures: 9, needsRedetect: false })
  })

  it('waits at least as long as Retry-After asks, up to a day', () => {
    const state = { health: 'healthy' as const, consecutiveFailures: 0, intervalHours: 24 }
    const hours = (retryAfterMs: number) =>
      nextHealth(state, { kind: 'error', errorClass: 'blocked', hostWide: true, retryAfterMs }).nextScrapeInHours
    expect(hours(6 * 3600_000)).toBe(6)
    expect(hours(90 * 3600_000)).toBe(24)
  })

  it('backs off exponentially and caps at a week', () => {
    expect([1, 2, 3, 4].map(backoffHours)).toEqual([2, 4, 8, 16])
    expect(backoffHours(20)).toBe(MAX_BACKOFF_HOURS)
  })

  it('re-checks suspicious results soon instead of backing off', () => {
    const t = nextHealth(healthy, { kind: 'soft', reason: 'suspect_empty' })
    expect(t.health).toBe('degraded')
    expect(t.nextScrapeInHours).toBe(6)
  })
})

describe('verify-delist decisions', () => {
  it('closes on hard evidence', () => {
    expect(decideDelist({ state: 'closed', reason: 'http_404' }, 2, 'html')).toEqual({ close: true, reason: 'http_404' })
  })

  it('keeps ambiguous jobs pending until they have been missing long enough', () => {
    expect(decideDelist({ state: 'unknown', reason: 'timeout' }, 2, 'html').close).toBe(false)
    expect(decideDelist({ state: 'open' }, 4, 'html').close).toBe(false)
    expect(decideDelist({ state: 'open' }, 5, 'html')).toEqual({ close: true, reason: 'missing_repeatedly' })
  })

  it('trusts ATS listings sooner', () => {
    expect(decideDelist({ state: 'open' }, 3, 'greenhouse')).toEqual({ close: true, reason: 'ats_unlisted' })
  })

  it('recognises redirects back to the listing', () => {
    expect(redirectedToListing('https://acme.com/careers/jobs/123', 'https://acme.com/careers')).toBe(true)
    expect(redirectedToListing('https://acme.com/jobs/123', 'https://acme.com/jobs/123?error=true')).toBe(true)
    expect(redirectedToListing('https://acme.com/jobs/123', 'https://www.acme.com/jobs/123/')).toBe(false)
  })
})

describe('toScrapeError', () => {
  const fetchFailure = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } })

  it('treats a temporary DNS failure as a retryable network error', () => {
    const err = toScrapeError(fetchFailure('EAI_AGAIN'))
    expect(err.errorClass).toBe('network')
    expect(err.retryable).toBe(true)
  })

  it('treats a domain that does not resolve as a recipe problem', () => {
    const err = toScrapeError(fetchFailure('ENOTFOUND'))
    expect(err.errorClass).toBe('config')
    expect(err.retryable).toBe(false)
  })
})

describe('normalizeEmploymentType', () => {
  it('maps common spellings', () => {
    expect(normalizeEmploymentType('Full-time')).toBe('full_time')
    expect(normalizeEmploymentType('FULL_TIME')).toBe('full_time')
    expect(normalizeEmploymentType('Permanent')).toBe('full_time')
    expect(normalizeEmploymentType('Internship')).toBe('internship')
    expect(normalizeEmploymentType('Contractor')).toBe('contract')
    expect(normalizeEmploymentType('Part time')).toBe('part_time')
    expect(normalizeEmploymentType('Something')).toBeNull()
  })
})

describe('block detection', () => {
  const workdayBlock = '<html><head><title>403 Forbidden</title></head><body><h1>Your request has been blocked.</h1></body></html>'

  it('recognises Workday\'s own block page, not just Cloudflare', () => {
    expect(errorClassForStatus(403, workdayBlock)).toBe('blocked')
    expect(errorClassForStatus(429)).toBe('blocked')
    expect(errorClassForStatus(403, 'nope')).toBe('http_4xx')
  })

  it('parses Retry-After as seconds or a date', () => {
    expect(parseRetryAfter('12')).toBe(12_000)
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:30 GMT', Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(30_000)
    expect(parseRetryAfter(null)).toBeUndefined()
    expect(parseRetryAfter('soon')).toBeUndefined()
    expect(parseRetryAfter('0')).toBeUndefined()
  })

  it('waits 30s on Workable 429s that send Retry-After: 0', () => {
    expect(retryWaitMs('0', 'apply.workable.com')).toBe(30_000)
    expect(retryWaitMs(null, 'apply.workable.com')).toBe(30_000)
    expect(retryWaitMs('12', 'apply.workable.com')).toBe(12_000)
    expect(retryWaitMs('0', 'boards-api.greenhouse.io')).toBeUndefined()
    // Every Workday employer has its own hostname, but the throttle is per IP: all of them back off the same way.
    expect(retryWaitMs(null, 'santander.wd3.myworkdayjobs.com')).toBe(20_000)
    expect(retryWaitMs('0', 'sonos.wd1.myworkdayjobs.com')).toBe(20_000)
  })
})
