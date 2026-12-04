import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isRecentSignup,
  purchaseEvent,
  rememberOnce,
  SIGN_UP_WINDOW_MS,
  signUpMethod,
} from './gtag'

describe('isRecentSignup', () => {
  const now = Date.parse('2026-12-04T12:00:00Z')

  it('counts an account created a few minutes ago', () => {
    expect(isRecentSignup(new Date(now - 5 * 60_000).toISOString(), now)).toBe(true)
  })

  it('ignores a returning account from last week', () => {
    expect(isRecentSignup(new Date(now - 8 * 24 * 60 * 60_000).toISOString(), now)).toBe(false)
  })

  it('still counts someone who verifies email later the same day', () => {
    expect(isRecentSignup(new Date(now - SIGN_UP_WINDOW_MS + 1000).toISOString(), now)).toBe(true)
  })

  it('rejects a bad timestamp', () => {
    expect(isRecentSignup('not-a-date', now)).toBe(false)
  })
})

describe('signUpMethod', () => {
  it('maps Google OAuth and everything else to email', () => {
    expect(signUpMethod('google')).toBe('google')
    expect(signUpMethod('email')).toBe('email')
    expect(signUpMethod(undefined)).toBe('email')
  })
})

describe('purchaseEvent', () => {
  it('uses Google Ads field names and the Stripe session id for dedupe', () => {
    expect(
      purchaseEvent({ transactionId: 'cs_test_1', value: 12.5, currency: 'USD' }),
    ).toEqual({ transaction_id: 'cs_test_1', value: 12.5, currency: 'USD' })
  })
})

describe('rememberOnce', () => {
  const store = new Map<string, string>()

  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('fires the first time and not again', () => {
    expect(rememberOnce('hunt.gtag.test')).toBe(true)
    expect(rememberOnce('hunt.gtag.test')).toBe(false)
  })
})
