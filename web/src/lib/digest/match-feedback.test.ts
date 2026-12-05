import { describe, expect, it } from 'vitest'
import { dueForFeedback, firstName, MATCH_FEEDBACK_DELAY_MS, renderMatchFeedback } from './match-feedback'

describe('firstName', () => {
  it('uses the first word of the full name', () => {
    expect(firstName('Priya Nair')).toBe('Priya')
    expect(firstName('  Maya  ')).toBe('Maya')
    expect(firstName('')).toBeNull()
    expect(firstName(null)).toBeNull()
  })
})

describe('dueForFeedback', () => {
  const now = new Date('2026-12-05T12:00:00Z')
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString()

  it('waits five minutes after they saw real jobs', () => {
    expect(dueForFeedback({ matchesSeenAt: ago(MATCH_FEEDBACK_DELAY_MS - 1), feedbackAskedAt: null }, now)).toBe(false)
    expect(dueForFeedback({ matchesSeenAt: ago(MATCH_FEEDBACK_DELAY_MS), feedbackAskedAt: null }, now)).toBe(true)
  })

  it('does not send before they have seen jobs, or twice', () => {
    expect(dueForFeedback({ matchesSeenAt: null, feedbackAskedAt: null }, now)).toBe(false)
    expect(dueForFeedback({ matchesSeenAt: ago(MATCH_FEEDBACK_DELAY_MS * 2), feedbackAskedAt: ago(60_000) }, now)).toBe(false)
  })
})

describe('renderMatchFeedback', () => {
  const unsub = 'https://hunt.careers/api/unsubscribe?c=1&t=2'

  it('is a personal note with the first name, questions, and a way to unsubscribe', () => {
    const email = renderMatchFeedback({ name: 'Priya Nair', unsubscribe: unsub })
    expect(email.subject).toBe('How do the matches feel?')
    expect(email.html).toContain('Hi Priya,')
    expect(email.html).not.toContain('Hi Priya Nair')
    expect(email.html).toContain("I'm Tal, the founder of Hunt")
    expect(email.html).toContain("How do the jobs we've matched you with feel?")
    expect(email.html).toContain('What made you decide to try Hunt?')
    expect(email.html).toContain('If you could change or add one thing')
    expect(email.html).toContain("This isn't an automated email")
    expect(email.html).toContain('Founder, Hunt')
    expect(email.html).toContain('Unsubscribe')
    expect(email.html).toContain('https://hunt.careers/api/unsubscribe?c=1&amp;t=2')
    expect(email.text).toContain('Hi Priya,')
    expect(email.text).toContain('Unsubscribe: https://hunt.careers/api/unsubscribe?c=1&t=2')
  })

  it('still greets when there is no name', () => {
    const email = renderMatchFeedback({ name: null, unsubscribe: unsub })
    expect(email.html).toContain('Hi,')
    expect(email.text.startsWith('Hi,')).toBe(true)
  })

  it('keeps copy free of em dashes', () => {
    const email = renderMatchFeedback({ name: 'Priya', unsubscribe: unsub })
    expect(email.subject + email.html + email.text).not.toMatch(/[—–]/)
  })
})
