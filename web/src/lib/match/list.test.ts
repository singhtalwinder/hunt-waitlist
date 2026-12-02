import { describe, expect, it } from 'vitest'
import { FALLBACK_RATES } from '@/lib/currency'
import {
  applyMatchQuery,
  clearFilters,
  DEFAULT_QUERY,
  matchesHref,
  parseMatchQuery,
  parseNewMatchIds,
  parseSelectedMatch,
  postedMs,
  queryHasFilters,
  salarySortValue,
  toggleFit,
  togglePlace,
  togglePosted,
  type ListableMatch,
} from './list'

const row = (over: Partial<ListableMatch> = {}): ListableMatch => ({
  id: over.id ?? 'm1',
  score: over.score ?? 80,
  verdict: over.verdict ?? 'strong',
  isNew: over.isNew ?? false,
  workplace: over.workplace ?? 'remote',
  postedMs: over.postedMs ?? Date.parse('2026-11-01T00:00:00Z'),
  salaryValue: 'salaryValue' in over ? (over.salaryValue ?? null) : 120_000,
})

describe('parseMatchQuery', () => {
  it('defaults to best match with nothing filtered', () => {
    expect(parseMatchQuery({})).toEqual(DEFAULT_QUERY)
  })

  it('reads known params and drops junk', () => {
    expect(
      parseMatchQuery({
        sort: 'newest',
        fit: 'stretch',
        place: 'remote,onsite,spaceship',
        posted: 'week',
        unseen: '1',
        salary: '1',
      }),
    ).toEqual({
      sort: 'newest',
      fit: 'stretch',
      places: ['remote', 'onsite'],
      posted: 'week',
      unseen: true,
      salary: true,
    })
  })

  it('takes the first value when a param is repeated', () => {
    expect(parseMatchQuery({ sort: ['salary', 'newest'] }).sort).toBe('salary')
  })
})

describe('matchesHref', () => {
  it('omits defaults so For you is a bare path', () => {
    expect(matchesHref('new', DEFAULT_QUERY)).toBe('/app/matches')
  })

  it('keeps tab and active options', () => {
    expect(matchesHref('saved', { ...DEFAULT_QUERY, sort: 'newest', places: ['hybrid'], unseen: true })).toBe(
      '/app/matches?tab=saved&sort=newest&place=hybrid&unseen=1',
    )
  })

  it('appends the open job when one is selected', () => {
    expect(matchesHref('new', DEFAULT_QUERY, 'm1')).toBe('/app/matches?job=m1')
    expect(matchesHref('saved', DEFAULT_QUERY, 'm1')).toBe('/app/matches?tab=saved&job=m1')
  })
})

describe('parseSelectedMatch', () => {
  it('reads a job id and ignores empty or overlong values', () => {
    expect(parseSelectedMatch({ job: 'm1' })).toBe('m1')
    expect(parseSelectedMatch({})).toBeNull()
    expect(parseSelectedMatch({ job: 'x'.repeat(80) })).toBeNull()
  })
})

describe('toggles', () => {
  it('turns a fit off when it is already on', () => {
    expect(toggleFit({ ...DEFAULT_QUERY, fit: 'strong' }, 'strong').fit).toBeNull()
    expect(toggleFit(DEFAULT_QUERY, 'stretch').fit).toBe('stretch')
  })

  it('keeps workplaces in a stable order', () => {
    const q = togglePlace(togglePlace(DEFAULT_QUERY, 'onsite'), 'remote')
    expect(q.places).toEqual(['remote', 'onsite'])
    expect(togglePlace(q, 'remote').places).toEqual(['onsite'])
  })

  it('clears filters without touching sort', () => {
    const q = clearFilters({ ...DEFAULT_QUERY, sort: 'salary', fit: 'strong', unseen: true, places: ['remote'] })
    expect(q).toEqual({ ...DEFAULT_QUERY, sort: 'salary' })
    expect(queryHasFilters(q)).toBe(false)
  })

  it('toggles posted recency exclusive of the others', () => {
    expect(togglePosted(DEFAULT_QUERY, 'week').posted).toBe('week')
    expect(togglePosted({ ...DEFAULT_QUERY, posted: 'week' }, 'week').posted).toBeNull()
    expect(togglePosted({ ...DEFAULT_QUERY, posted: 'week' }, 'today').posted).toBe('today')
  })
})

describe('applyMatchQuery', () => {
  const now = Date.parse('2026-12-01T12:00:00Z')
  const rows = [
    row({ id: 'new-remote', score: 70, isNew: true, workplace: 'remote', postedMs: now - 2 * 3600_000, salaryValue: null }),
    row({ id: 'old-onsite', score: 95, isNew: false, workplace: 'onsite', postedMs: now - 20 * 864e5, salaryValue: 200_000, verdict: 'stretch' }),
    row({ id: 'week-hybrid', score: 88, isNew: false, workplace: 'hybrid', postedMs: now - 3 * 864e5, salaryValue: 90_000 }),
  ]

  it('sorts by score by default', () => {
    expect(applyMatchQuery(rows, DEFAULT_QUERY, now).map((m) => m.id)).toEqual(['old-onsite', 'week-hybrid', 'new-remote'])
  })

  it('sorts by recency and salary, sending missing salaries last', () => {
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, sort: 'newest' }, now).map((m) => m.id)).toEqual(['new-remote', 'week-hybrid', 'old-onsite'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, sort: 'salary' }, now).map((m) => m.id)).toEqual(['old-onsite', 'week-hybrid', 'new-remote'])
  })

  it('filters by fit, workplace, unseen, salary and recency', () => {
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, fit: 'stretch' }, now).map((m) => m.id)).toEqual(['old-onsite'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, places: ['remote', 'hybrid'] }, now).map((m) => m.id)).toEqual(['week-hybrid', 'new-remote'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, unseen: true }, now).map((m) => m.id)).toEqual(['new-remote'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, salary: true }, now).map((m) => m.id)).toEqual(['old-onsite', 'week-hybrid'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, posted: 'week' }, now).map((m) => m.id)).toEqual(['week-hybrid', 'new-remote'])
    expect(applyMatchQuery(rows, { ...DEFAULT_QUERY, posted: 'today' }, now).map((m) => m.id)).toEqual(['new-remote'])
  })
})

describe('salarySortValue / postedMs', () => {
  it('converts listed pay into the currency they think in', () => {
    expect(salarySortValue(80_000, 100_000, 'USD', 'GBP', FALLBACK_RATES)).toBeCloseTo(79_000, -2)
    expect(salarySortValue(null, null, 'USD', 'GBP', FALLBACK_RATES)).toBeNull()
  })

  it('prefers the posted date, then first seen, then when we matched it', () => {
    expect(postedMs('2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z', '2026-09-01T00:00:00Z')).toBe(Date.parse('2026-01-01T00:00:00Z'))
    expect(postedMs(null, '2026-06-01T00:00:00Z', '2026-09-01T00:00:00Z')).toBe(Date.parse('2026-06-01T00:00:00Z'))
    expect(postedMs(null, null, '2026-09-01T00:00:00Z')).toBe(Date.parse('2026-09-01T00:00:00Z'))
  })
})

describe('parseNewMatchIds', () => {
  it('ignores an empty cookie and overlong junk', () => {
    expect([...parseNewMatchIds(undefined)]).toEqual([])
    expect([...parseNewMatchIds('a,b,' + 'x'.repeat(80))]).toEqual(['a', 'b'])
  })
})
