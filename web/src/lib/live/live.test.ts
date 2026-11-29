import { describe, expect, it } from 'vitest'
import { timeAgo } from '@/components/marketing/relative-time'
import { LOGO_DOMAINS, logoFor } from './brands'

describe('timeAgo', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()
  it('formats minutes, hours and days', () => {
    expect(timeAgo(ago(20_000), now)).toBe('just now')
    expect(timeAgo(ago(5 * 60_000), now)).toBe('5 min ago')
    expect(timeAgo(ago(60 * 60_000), now)).toBe('1 hour ago')
    expect(timeAgo(ago(5 * 3600_000), now)).toBe('5 hours ago')
    expect(timeAgo(ago(2 * 86_400_000), now)).toBe('2 days ago')
  })
  it('never goes negative for future timestamps', () => {
    expect(timeAgo(ago(-60_000), now)).toBe('just now')
  })
})

describe('logo helpers', () => {
  it('has unique, lowercase bare domains', () => {
    expect(new Set(LOGO_DOMAINS).size).toBe(LOGO_DOMAINS.length)
    for (const d of LOGO_DOMAINS) expect(d).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
  })
  it('prefers a stored logo and otherwise builds a favicon url', () => {
    expect(logoFor('stripe.com', 'https://cdn.example/logo.png')).toBe('https://cdn.example/logo.png')
    expect(logoFor('stripe.com')).toContain('domain=stripe.com')
  })
})
