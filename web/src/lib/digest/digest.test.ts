import { describe, expect, it } from 'vitest'
import { isoWeek, renderDigest } from './digest'

const item = (n: number, verdict = 'strong') => ({
  matchId: `m${n}`,
  title: `Engineer ${n}`,
  company: `Co ${n}`,
  location: 'London',
  verdict,
  why: 'You built <payments> at scale.',
  url: `https://jobs.example.com/${n}`,
})

describe('renderDigest', () => {
  it('leads with strong fits and escapes model text', () => {
    const email = renderDigest({ name: 'Jane Doe', items: [item(1), item(2, 'stretch')], lockedCount: 0, unsubscribe: 'https://x/u' })
    expect(email.subject).toBe('1 strong fit this week, including Co 1')
    expect(email.html).toContain('Hi Jane,')
    expect(email.html).toContain('&lt;payments&gt;')
    expect(email.html).not.toContain('<payments>')
    expect(email.text).toContain('https://jobs.example.com/2')
    expect(email.html).toContain('href="https://x/u"')
    expect(email.html).toContain('Unsubscribe')
    expect(email.text).toContain('Unsubscribe: https://x/u')
  })

  it('says so honestly when nothing fits', () => {
    const email = renderDigest({ name: null, items: [], lockedCount: 0, unsubscribe: 'https://x/u' })
    expect(email.subject).toBe('No strong fits this week')
    expect(email.text).toContain('nothing was a strong fit')
  })

  it('mentions locked matches for free accounts', () => {
    const email = renderDigest({ name: 'J', items: [item(1)], lockedCount: 4, unsubscribe: 'https://x/u' })
    expect(email.html).toContain('+4 more matches')
  })
})

describe('isoWeek', () => {
  it('handles year boundaries', () => {
    expect(isoWeek(new Date('2026-11-30T12:00:00Z'))).toBe('2026-W49')
    expect(isoWeek(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53')
    expect(isoWeek(new Date('2025-12-29T12:00:00Z'))).toBe('2026-W01')
  })
})
