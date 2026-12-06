import { describe, expect, it } from 'vitest'
import { isoWeek, isoWeekStart, latestComplete, parsePeriodKey, periodOf, previousPeriod, shiftPeriod } from './periods'

const d = (s: string) => new Date(`${s}T12:00:00.000Z`)
const iso = (x: Date) => x.toISOString().slice(0, 10)

describe('isoWeek', () => {
  it('numbers weeks by their Thursday, so early January can belong to the old year', () => {
    expect(isoWeek(d('2026-12-06'))).toEqual({ year: 2026, week: 49 }) // a Sunday
    expect(isoWeek(d('2026-12-07'))).toEqual({ year: 2026, week: 50 }) // Monday
    expect(isoWeek(d('2027-01-01'))).toEqual({ year: 2026, week: 53 })
    expect(isoWeek(d('2027-01-04'))).toEqual({ year: 2027, week: 1 })
    expect(isoWeek(d('2024-12-30'))).toEqual({ year: 2025, week: 1 })
  })

  it('finds the Monday of a week and round-trips', () => {
    expect(iso(isoWeekStart(2026, 49))).toBe('2026-11-30')
    expect(iso(isoWeekStart(2026, 53))).toBe('2026-12-28')
    expect(iso(isoWeekStart(2027, 1))).toBe('2027-01-04')
    for (const day of ['2026-01-01', '2026-06-15', '2026-12-31', '2027-01-03']) {
      const { year, week } = isoWeek(d(day))
      expect(isoWeekStart(year, week).getTime()).toBeLessThanOrEqual(d(day).getTime())
    }
  })
})

describe('periodOf', () => {
  it('builds each kind with an exclusive end', () => {
    const w = periodOf('weekly', d('2026-12-06'))
    expect([w.key, iso(w.from), iso(w.to)]).toEqual(['2026-W49', '2026-11-30', '2026-12-07'])
    const m = periodOf('monthly', d('2026-12-06'))
    expect([m.key, iso(m.from), iso(m.to)]).toEqual(['2026-12', '2026-12-01', '2027-01-01'])
    const q = periodOf('quarterly', d('2026-11-15'))
    expect([q.key, iso(q.from), iso(q.to)]).toEqual(['2026-Q4', '2026-10-01', '2027-01-01'])
    const y = periodOf('yearly', d('2026-06-01'))
    expect([y.key, iso(y.from), iso(y.to)]).toEqual(['2026', '2026-01-01', '2027-01-01'])
    const day = periodOf('daily', d('2026-12-06'))
    expect([day.key, iso(day.to)]).toEqual(['2026-12-06', '2026-12-07'])
  })

  it('labels a week with its dates', () => {
    expect(periodOf('weekly', d('2026-12-02')).label).toBe('Week 49, 2026 (30 Nov to 6 Dec)')
    expect(periodOf('quarterly', d('2026-02-02')).label).toBe('Q1 2026')
    expect(periodOf('monthly', d('2026-02-02')).label).toBe('February 2026')
  })
})

describe('previous and latest complete periods', () => {
  it('steps back across month, quarter and year boundaries', () => {
    expect(previousPeriod(periodOf('monthly', d('2027-01-10'))).key).toBe('2026-12')
    expect(previousPeriod(periodOf('quarterly', d('2027-01-10'))).key).toBe('2026-Q4')
    expect(previousPeriod(periodOf('yearly', d('2027-01-10'))).key).toBe('2026')
    expect(previousPeriod(periodOf('weekly', d('2027-01-05'))).key).toBe('2026-W53')
    expect(shiftPeriod(periodOf('monthly', d('2026-03-10')), 3).key).toBe('2025-12')
  })

  it('returns the last period that has fully ended', () => {
    const now = new Date('2026-12-07T06:00:00.000Z') // Monday morning
    expect(latestComplete('weekly', now).key).toBe('2026-W49')
    expect(latestComplete('daily', now).key).toBe('2026-12-06')
    expect(latestComplete('monthly', now).key).toBe('2026-11')
    expect(latestComplete('quarterly', now).key).toBe('2026-Q3')
    expect(latestComplete('yearly', now).key).toBe('2025')
  })
})

describe('parsePeriodKey', () => {
  it('parses valid keys and rejects the rest', () => {
    expect(parsePeriodKey('weekly', '2026-W49')?.key).toBe('2026-W49')
    expect(parsePeriodKey('monthly', '2026-12')?.key).toBe('2026-12')
    expect(parsePeriodKey('quarterly', '2026-Q4')?.key).toBe('2026-Q4')
    expect(parsePeriodKey('yearly', '2026')?.key).toBe('2026')
    expect(parsePeriodKey('daily', '2026-12-05')?.key).toBe('2026-12-05')
    expect(parsePeriodKey('weekly', '2026-W53')?.key).toBe('2026-W53') // 2026 has 53 ISO weeks
  })

  it('rejects keys of the wrong kind or impossible dates', () => {
    expect(parsePeriodKey('weekly', '2026-12')).toBeNull()
    expect(parsePeriodKey('monthly', '2026-13')).toBeNull()
    expect(parsePeriodKey('quarterly', '2026-Q5')).toBeNull()
    expect(parsePeriodKey('daily', '2026-02-30')).toBeNull()
    expect(parsePeriodKey('weekly', '2025-W53')).toBeNull() // 2025 has 52 weeks
    expect(parsePeriodKey('yearly', 'abcd')).toBeNull()
  })
})
