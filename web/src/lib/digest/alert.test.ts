import { describe, expect, it } from 'vitest'
import type { DigestItem } from './digest'
import { renderMatchAlert } from './alert'

const item = (over: Partial<DigestItem> = {}): DigestItem => ({
  matchId: 'm1',
  title: 'Director of Operations',
  company: 'Acme',
  location: 'London',
  verdict: 'strong',
  why: 'Ran logistics at scale.',
  url: 'https://example.com/job',
  ...over,
})

const base = { name: 'Priya Nair', lockedCount: 0, unsubscribe: 'https://example.com/unsub' }

describe('renderMatchAlert', () => {
  it('names the company and says the email is one-time', () => {
    const { subject, html, text } = renderMatchAlert({ ...base, items: [item()] })
    expect(subject).toBe('A new role fits your preferences, including Acme')
    expect(html).toContain('one-time email')
    expect(text).toContain('Director of Operations at Acme')
  })

  it('counts held-back matches in the subject and offers an upgrade only when there are some', () => {
    const withLocked = renderMatchAlert({ ...base, items: [item(), item({ matchId: 'm2' })], lockedCount: 3 })
    expect(withLocked.subject).toContain('5 new roles fit')
    expect(withLocked.html).toContain('Upgrade to see them all')
    expect(renderMatchAlert({ ...base, items: [item()] }).html).not.toContain('Upgrade')
  })

  it('escapes anything that came from a job listing', () => {
    const { html } = renderMatchAlert({ ...base, items: [item({ title: '<script>x</script>', why: 'a & b' })] })
    expect(html).not.toContain('<script>')
    expect(html).toContain('a &amp; b')
  })
})
