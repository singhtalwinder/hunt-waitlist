import { beforeAll, describe, expect, it } from 'vitest'
import { emailClickUrl, emailOpenUrl, verifyEmailClick, verifyEmailOpen, withEmailTracking } from './email-track'

beforeAll(() => {
  process.env.UNSUBSCRIBE_SECRET ??= 'test-unsubscribe-secret'
  process.env.NEXT_PUBLIC_SITE_URL ??= 'https://hunt.careers'
})

describe('email open/click tokens', () => {
  it('signs an open pixel that cannot be reused for another account', () => {
    const url = new URL(emailOpenUrl('11111111-1111-4111-8111-111111111111', 'onboarding_nudge'))
    expect(url.pathname).toBe('/api/email/open')
    expect(verifyEmailOpen(url.searchParams.get('c'), url.searchParams.get('k'), url.searchParams.get('t'))).toBe(true)
    expect(verifyEmailOpen('22222222-2222-4222-8222-222222222222', url.searchParams.get('k'), url.searchParams.get('t'))).toBe(false)
  })

  it('binds a click token to the destination url', () => {
    const dest = 'https://hunt.careers/app/onboarding'
    const url = new URL(emailClickUrl('11111111-1111-4111-8111-111111111111', 'onboarding_nudge', dest))
    expect(url.pathname).toBe('/api/email/click')
    expect(verifyEmailClick(url.searchParams.get('c'), url.searchParams.get('k'), url.searchParams.get('u'), url.searchParams.get('t'))).toBe(true)
    expect(verifyEmailClick(url.searchParams.get('c'), url.searchParams.get('k'), 'https://evil.example', url.searchParams.get('t'))).toBe(false)
  })
})

describe('withEmailTracking', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const unsub = 'https://hunt.careers/api/unsubscribe?c=1&t=2'

  it('wraps the CTA, leaves unsubscribe alone, and adds an open pixel', () => {
    const html = withEmailTracking(
      `<body><a href="https://hunt.careers/app/onboarding">Continue setup</a><a href="${unsub}">Unsubscribe</a></body>`,
      id,
      'onboarding_nudge',
    )
    expect(html).toContain('/api/email/click?')
    expect(html).toContain('/api/email/open?')
    expect(html).toContain(`href="${unsub}"`)
    expect(html).not.toMatch(/href="https:\/\/hunt\.careers\/app\/onboarding"/)
  })
})
