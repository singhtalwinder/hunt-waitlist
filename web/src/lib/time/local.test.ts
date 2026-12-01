import { describe, expect, it } from 'vitest'
import { alertSlot, localParts, timezoneFor } from './local'

describe('timezoneFor', () => {
  it('maps the home country', () => {
    expect(timezoneFor({ homeCountry: 'US' })).toBe('America/New_York')
    expect(timezoneFor({ homeCountry: 'gb' })).toBe('Europe/London')
    expect(timezoneFor({ homeCountry: ' IN ' })).toBe('Asia/Kolkata')
  })
  it('falls back to the first region we recognise', () => {
    expect(timezoneFor({ homeCountry: 'OTHER', regions: ['mars', 'eu'] })).toBe('Europe/Berlin')
    expect(timezoneFor({ homeCountry: null, regions: ['uk'] })).toBe('Europe/London')
  })
  it('returns null rather than guessing', () => {
    expect(timezoneFor(null)).toBeNull()
    expect(timezoneFor({})).toBeNull()
    expect(timezoneFor({ homeCountry: 'ZZ', regions: [] })).toBeNull()
    expect(timezoneFor({ homeCountry: 5, regions: 'eu' })).toBeNull()
  })
})

describe('localParts', () => {
  it('converts across the date line and uses a 24h clock', () => {
    expect(localParts(new Date('2026-12-01T14:05:00Z'), 'America/New_York')).toEqual({ date: '2026-12-01', hour: 9 })
    expect(localParts(new Date('2026-12-01T00:30:00Z'), 'America/New_York')).toEqual({ date: '2026-11-30', hour: 19 })
    expect(localParts(new Date('2026-12-01T16:00:00Z'), 'Pacific/Auckland')).toEqual({ date: '2026-12-02', hour: 5 })
  })
})

describe('alertSlot', () => {
  it('fires at 9am and 6pm local only', () => {
    expect(alertSlot(new Date('2026-12-01T14:05:00Z'), 'America/New_York')).toBe('2026-12-01T09')
    expect(alertSlot(new Date('2026-12-01T23:05:00Z'), 'America/New_York')).toBe('2026-12-01T18')
    expect(alertSlot(new Date('2026-12-01T20:05:00Z'), 'America/New_York')).toBeNull()
    expect(alertSlot(new Date('2026-12-01T03:05:00Z'), 'America/New_York')).toBeNull()
  })
  it('follows daylight saving', () => {
    // 9am in New York is 13:00 UTC in summer, 14:00 UTC in winter.
    expect(alertSlot(new Date('2026-07-01T13:05:00Z'), 'America/New_York')).toBe('2026-07-01T09')
    expect(alertSlot(new Date('2026-07-01T14:05:00Z'), 'America/New_York')).toBeNull()
  })
  it('handles half-hour zones', () => {
    expect(alertSlot(new Date('2026-12-01T03:35:00Z'), 'Asia/Kolkata')).toBe('2026-12-01T09')
  })
  it('gives the same key for any run within the hour', () => {
    const a = alertSlot(new Date('2026-12-01T14:00:00Z'), 'America/New_York')
    const b = alertSlot(new Date('2026-12-01T14:59:59Z'), 'America/New_York')
    expect(a).toBe(b)
  })
})
