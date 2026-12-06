import { describe, expect, it } from 'vitest'
import { planDiff, jobContentHash, type DiffPlan, type ExistingJob } from './diff'
import {
  agedJobs,
  buildScrapeEvents,
  dateChange,
  fieldChanges,
  isAgeRuleReason,
  lineageKey,
  longListedRow,
  planLongListed,
  staleJobIds,
  tracksPostingDates,
} from './history'
import type { ExtractedJob } from './types'
import { jobKey, MAX_JOB_AGE_DAYS } from './validate'

const NOW = Date.parse('2026-12-06T00:00:00.000Z')
const daysAgo = (n: number) => new Date(NOW - n * 864e5).toISOString()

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

function stored(n: number, status = 'active', overrides: Partial<ExistingJob> = {}, jobOverrides: Partial<ExtractedJob> = {}): ExistingJob {
  const j = job(n, jobOverrides)
  return {
    id: `id-${n}`,
    external_id: j.externalId,
    url: j.url,
    content_hash: jobContentHash(j),
    status,
    posted_at: j.postedAt,
    title: j.title,
    location_raw: j.location,
    workplace: j.workplace,
    employment_type: null,
    salary_min: null,
    salary_max: null,
    salary_currency: null,
    closed_at: null,
    close_reason: null,
    ...overrides,
  }
}

const base = { complete: true, authoritative: true, lastGoodCount: null }

describe('tracksPostingDates and isAgeRuleReason', () => {
  it('tracks only ATS sources with absolute dates', () => {
    expect(tracksPostingDates('greenhouse')).toBe(true)
    expect(tracksPostingDates('lever')).toBe(true)
    // Workday dates are "now minus N days", so they would look like a re-listing every day.
    expect(tracksPostingDates('workday')).toBe(false)
    expect(tracksPostingDates('html')).toBe(false)
    expect(tracksPostingDates('llm')).toBe(false)
    expect(tracksPostingDates(null)).toBe(false)
  })

  it('recognises Hunt age-rule closures whatever the cap was at the time', () => {
    for (const r of ['older_than_28_days', 'older_than_56_days', 'older_than_90_days']) expect(isAgeRuleReason(r)).toBe(true)
    for (const r of ['http_404', 'redirect_listing', 'ats_unlisted', 'closed_text', null, undefined]) expect(isAgeRuleReason(r)).toBe(false)
  })
})

describe('dateChange', () => {
  it('reports only a later date by more than a day', () => {
    expect(dateChange(daysAgo(30), daysAgo(3))).toEqual({ from: daysAgo(30), to: daysAgo(3) })
    expect(dateChange(daysAgo(3), daysAgo(3))).toBeNull()
    expect(dateChange(daysAgo(3), daysAgo(3.5))).toBeNull() // within a day
    expect(dateChange(daysAgo(3), daysAgo(30))).toBeNull() // moved earlier: a correction, ignored
  })

  it('ignores missing or unreadable dates', () => {
    expect(dateChange(null, daysAgo(1))).toBeNull()
    expect(dateChange(daysAgo(1), null)).toBeNull()
    expect(dateChange('nope', daysAgo(1))).toBeNull()
  })
})

describe('fieldChanges', () => {
  const s = stored(1)

  it('is null when nothing tracked changed', () => {
    expect(fieldChanges(s, job(1))).toBeNull()
    // A description-only edit is not logged.
    expect(fieldChanges(s, job(1, { description: 'Different text' }))).toBeNull()
  })

  it('records a title change with old and new values', () => {
    expect(fieldChanges(s, job(1, { title: 'Senior Software Engineer 1' }))).toEqual({
      title: { from: 'Software Engineer 1', to: 'Senior Software Engineer 1' },
    })
  })

  it('records pay added after posting, and a raised range', () => {
    const added = fieldChanges(s, job(1, { salaryMin: 100000, salaryMax: 130000, salaryCurrency: 'usd' }))
    expect(added?.salary).toEqual({ from: { min: null, max: null, currency: null }, to: { min: 100000, max: 130000, currency: 'USD' } })
    const raised = fieldChanges({ ...s, salary_min: 100000, salary_max: 130000, salary_currency: 'USD' }, job(1, { salaryMin: 110000, salaryMax: 140000, salaryCurrency: 'USD' }))
    expect(raised?.salary).toBeDefined()
  })

  it('does not read pay the board no longer states as a change (enrichment may have filled it from the description)', () => {
    expect(fieldChanges({ ...s, salary_min: 90000, salary_max: 110000, salary_currency: 'USD' }, job(1))).toBeNull()
  })

  it('compares workplace and location only when the board states them', () => {
    expect(fieldChanges({ ...s, workplace: 'remote' }, job(1, { workplace: 'unknown' }))).toBeNull()
    expect(fieldChanges({ ...s, location_raw: 'Paris' }, job(1, { location: null }))).toBeNull()
    expect(fieldChanges({ ...s, workplace: 'onsite' }, job(1, { workplace: 'remote' }))?.workplace).toEqual({ from: 'onsite', to: 'remote' })
    expect(fieldChanges(s, job(1, { location: 'Berlin' }))?.location).toEqual({ from: 'London', to: 'Berlin' })
  })
})

describe('staleJobIds', () => {
  const old = daysAgo(MAX_JOB_AGE_DAYS + 5)

  it('closes jobs past the cap that are not in this run', () => {
    expect(staleJobIds([stored(1, 'active', { posted_at: old })], [job(2, { postedAt: daysAgo(2) })], NOW)).toEqual(['id-1'])
  })

  it('leaves a job the employer re-dated inside the window (present and fresh)', () => {
    const existing = [stored(1, 'active', { posted_at: old })]
    expect(staleJobIds(existing, [job(1, { postedAt: daysAgo(2) })], NOW)).toEqual([])
  })

  it('matches by normalised URL when there is no external id', () => {
    const existing = [{ ...stored(1, 'active', { posted_at: old }), external_id: null, url: 'https://www.acme.com/jobs/1/' }]
    expect(staleJobIds(existing, [job(1, { externalId: null, postedAt: daysAgo(1) })], NOW)).toEqual([])
  })

  it('ignores closed, fresh and undated jobs', () => {
    const existing = [stored(1, 'closed', { posted_at: old }), stored(2, 'active', { posted_at: daysAgo(3) }), stored(3, 'active', { posted_at: null })]
    expect(staleJobIds(existing, [], NOW)).toEqual([])
  })
})

describe('planDiff history fields', () => {
  it('lists closed jobs that came back, and only closed ones', () => {
    const existing = [stored(1, 'closed'), stored(2, 'pending_delist'), stored(3)]
    const plan = planDiff({ ...base, existing, incoming: [job(1), job(2), job(3)] })
    expect(plan.reopenedIds).toEqual(['id-1'])
  })

  it('records an employer re-date only when dates are tracked, and only a later date', () => {
    const existing = [stored(1, 'active', { posted_at: daysAgo(40) })]
    const incoming = [job(1, { postedAt: daysAgo(2) })]
    const tracked = planDiff({ ...base, existing, incoming, trackDates: true })
    expect(tracked.dateChanges).toEqual([{ id: 'id-1', from: daysAgo(40), to: daysAgo(2) }])
    expect(tracked.status).toBe('success') // a re-date alone is not "unchanged"
    expect(planDiff({ ...base, existing, incoming, trackDates: false }).dateChanges).toEqual([])
    const earlier = planDiff({ ...base, existing: [stored(1, 'active', { posted_at: daysAgo(2) })], incoming: [job(1, { postedAt: daysAgo(40) })], trackDates: true })
    expect(earlier.dateChanges).toEqual([])
  })
})

describe('buildScrapeEvents', () => {
  const plan = (over: Partial<DiffPlan>): DiffPlan => ({
    status: 'success',
    guard: null,
    inserts: [],
    updates: [],
    seenIds: [],
    missingIds: [],
    reopenedIds: [],
    dateChanges: [],
    ...over,
  })

  it('writes a reopened event with how long the job was down', () => {
    const existing = [stored(1, 'closed', { closed_at: daysAgo(6), close_reason: 'ats_unlisted' })]
    const [event] = buildScrapeEvents('co', plan({ reopenedIds: ['id-1'] }), existing, 'greenhouse', NOW)
    expect(event).toMatchObject({ job_id: 'id-1', company_id: 'co', event: 'reopened', reason: 'ats_unlisted' })
    expect(event.detail).toMatchObject({ close_reason: 'ats_unlisted', days_closed: 6 })
  })

  it('does not log a job Hunt itself closed for age (the cap has changed over time) as an employer re-listing', () => {
    const existing = [stored(1, 'closed', { closed_at: daysAgo(6), close_reason: 'older_than_28_days' })]
    expect(buildScrapeEvents('co', plan({ reopenedIds: ['id-1'] }), existing, 'greenhouse', NOW)).toEqual([])
  })

  it('writes changed and date_changed events', () => {
    const existing = [stored(1), stored(2)]
    const events = buildScrapeEvents(
      'co',
      plan({
        updates: [{ id: 'id-1', job: job(1, { title: 'Staff Engineer' }) }],
        dateChanges: [{ id: 'id-2', from: daysAgo(30), to: daysAgo(1) }],
      }),
      existing,
      'lever',
      NOW,
    )
    expect(events.map((e) => e.event)).toEqual(['changed', 'date_changed'])
    expect(events[1].detail).toMatchObject({ method: 'lever' })
  })

  it('writes nothing for an edit that touched no tracked field', () => {
    const events = buildScrapeEvents('co', plan({ updates: [{ id: 'id-1', job: job(1, { description: 'New text' }) }] }), [stored(1)], 'lever', NOW)
    expect(events).toEqual([])
  })
})

describe('lineageKey', () => {
  const co = 'company-1'

  it('is the same for the same role written differently', () => {
    const a = lineageKey(co, 'Senior Software Engineer (m/f/d)', 'Berlin, Germany')
    expect(lineageKey(co, 'senior  software engineer', 'berlin germany')).toBe(a)
    expect(lineageKey(co, 'Senior Software Engineer [Req 123456]', 'Berlin, Germany')).toBe(a)
    expect(lineageKey(co, 'Senior Software Engineer - #98765', 'Berlin, Germany')).toBe(a)
  })

  it('keeps apart different roles, levels, places and employers', () => {
    const a = lineageKey(co, 'Software Engineer 2', 'London')
    expect(lineageKey(co, 'Software Engineer 3', 'London')).not.toBe(a)
    expect(lineageKey(co, 'Software Engineer 2', 'Paris')).not.toBe(a)
    expect(lineageKey('company-2', 'Software Engineer 2', 'London')).not.toBe(a)
  })

  it('handles accents and a missing location', () => {
    expect(lineageKey(co, 'Ingénieur Logiciel', 'Zürich')).toBe(lineageKey(co, 'Ingenieur Logiciel', 'Zurich'))
    expect(lineageKey(co, 'Nurse', null)).toBe(lineageKey(co, 'Nurse', ''))
  })
})

describe('agedJobs and planLongListed', () => {
  const aged = [job(1, { postedAt: daysAgo(80) }), job(2, { postedAt: daysAgo(200) })]

  it('picks only dated postings past the cap', () => {
    const all = [...aged, job(3, { postedAt: daysAgo(5) }), job(4, { postedAt: null }), job(5, { postedAt: 'garbage' })]
    expect(agedJobs(all, NOW).map((j) => j.externalId)).toEqual(['ext-1', 'ext-2'])
  })

  it('inserts new, touches seen, and strikes the missing only for an authoritative complete read', () => {
    const existing = [
      { id: 'a', job_key: jobKey(job(1)), ended_at: null },
      { id: 'b', job_key: 'id:gone', ended_at: null },
      { id: 'c', job_key: 'id:already-ended', ended_at: '2026-12-01T00:00:00Z' },
    ]
    const plan = planLongListed(existing, aged, { authoritative: true, complete: true })
    expect(plan.insert.map((j) => j.externalId)).toEqual(['ext-2'])
    expect(plan.touchIds).toEqual(['a'])
    expect(plan.strikeIds).toEqual(['b'])
    expect(planLongListed(existing, aged, { authoritative: false, complete: true }).strikeIds).toEqual([])
    expect(planLongListed(existing, aged, { authoritative: true, complete: false }).strikeIds).toEqual([])
  })

  it('touches a row that had ended and is listed again, so the end is cleared', () => {
    const plan = planLongListed([{ id: 'c', job_key: jobKey(job(1)), ended_at: '2026-12-01T00:00:00Z' }], aged, { authoritative: true, complete: true })
    expect(plan.touchIds).toEqual(['c'])
  })

  it('caps how many new rows one run can add and ignores duplicates', () => {
    const many = Array.from({ length: 10 }, (_, i) => job(i + 1, { postedAt: daysAgo(90) }))
    expect(planLongListed([], [...many, many[0]], { authoritative: true, complete: true, max: 4 }).insert).toHaveLength(4)
  })

  it('builds a row with the rule-based family and a lineage key', () => {
    const row = longListedRow('co', job(1, { title: 'Registered Nurse', postedAt: daysAgo(80) }))
    expect(row).toMatchObject({ company_id: 'co', job_key: 'id:ext-1', title: 'Registered Nurse' })
    expect(row.lineage_key).toBe(lineageKey('co', 'Registered Nurse', 'London'))
    expect(row.role_family).toBeTruthy()
  })
})
