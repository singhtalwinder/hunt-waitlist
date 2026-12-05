import { describe, expect, it } from 'vitest'
import { conversion, emptyProductStats, eventCount, eventDetail, isProductEvent } from './events'

const empty = { ...emptyProductStats(), events: { apply_cta_clicked: { n: 4, users: 2 } } }

describe('product tracking helpers', () => {
  it('accepts only funnel event names', () => {
    expect(isProductEvent('apply_cta_clicked')).toBe(true)
    expect(isProductEvent('$pageview')).toBe(false)
  })

  it('formats funnel conversion', () => {
    expect(conversion(3, 10)).toBe('30%')
    expect(conversion(0, 0)).toBe('—')
  })

  it('reads event counts with a zero default', () => {
    expect(eventCount(empty, 'apply_cta_clicked')).toEqual({ n: 4, users: 2 })
    expect(eventCount(empty, 'session_started')).toEqual({ n: 0, users: 0 })
  })

  it('summarises event properties for the activity table', () => {
    expect(eventDetail('onboarding_step', { step: 'resume' })).toBe('Resume')
    expect(eventDetail('onboarding_step', { step: 'experience' })).toBe('Work history')
    expect(eventDetail('onboarding_step', { step: 'education' })).toBe('Education')
    expect(eventDetail('onboarding_step', { step: 'about' })).toBe('About you')
    expect(eventDetail('onboarding_step', { step: 'languages' })).toBe('Languages')
    expect(eventDetail('apply_cta_clicked', { company: 'Acme' })).toBe('Acme')
    expect(eventDetail('matches_checked', { returning: true, unseen: 3 })).toBe('3 new since last look')
    expect(eventDetail('email_opened', { kind: 'onboarding_nudge' })).toBe('Onboarding')
    expect(eventDetail('email_opened', { kind: 'match_feedback' })).toBe('Match feedback')
    expect(eventDetail('email_clicked', { kind: 'alert', url: 'https://hunt.careers/app/matches' })).toBe('Match alert · /app/matches')
  })
})

describe('employer submission event', () => {
  it('is a funnel event and shows status and top-level domain only', () => {
    expect(isProductEvent('employer_submitted')).toBe(true)
    expect(eventDetail('employer_submitted', { status: 'added', tld: 'id' })).toBe('added · .id')
    expect(eventDetail('employer_submitted', { status: 'rejected' })).toBe('rejected')
  })
})
