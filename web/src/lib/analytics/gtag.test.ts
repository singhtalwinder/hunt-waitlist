import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADS_CONVERSIONS,
  adsConversion,
  CONSENT_DENIED_REGIONS,
  gtagEvent,
  gtmBootstrap,
  isRecentSignup,
  purchaseEvent,
  rememberOnce,
  setUserData,
  SIGN_UP_WINDOW_MS,
  signUpMethod,
} from './gtag'

describe('gtag commands', () => {
  let dataLayer: unknown[]

  beforeEach(() => {
    dataLayer = []
    vi.stubGlobal('window', { dataLayer })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('pushes an arguments object, which is the only form the Google tag runs', () => {
    gtagEvent('sign_up', { method: 'email' })
    expect(dataLayer).toHaveLength(1)
    const pushed = dataLayer[0] as IArguments
    expect(Array.isArray(pushed)).toBe(false)
    expect(Object.prototype.toString.call(pushed)).toBe('[object Arguments]')
    expect(Array.from(pushed)).toEqual(['event', 'sign_up', { method: 'email' }])
  })

  it('counts an Ads conversion action by its send_to label', () => {
    adsConversion('AW-1/abc', { transaction_id: 'u1' })
    expect(Array.from(dataLayer[0] as IArguments)).toEqual([
      'event',
      'conversion',
      { send_to: 'AW-1/abc', transaction_id: 'u1' },
    ])
  })

  it('does nothing for a conversion without a label', () => {
    adsConversion('')
    expect(dataLayer).toHaveLength(0)
  })

  it('has both conversion labels set on the Hunt Ads account', () => {
    expect(ADS_CONVERSIONS.signUp).toMatch(/^AW-18613265102\/.+/)
    expect(ADS_CONVERSIONS.purchase).toMatch(/^AW-18613265102\/.+/)
    expect(ADS_CONVERSIONS.purchase).not.toBe(ADS_CONVERSIONS.signUp)
  })

  it('sets a normalised email as user_data before a conversion', () => {
    setUserData('  Ada@Example.COM ')
    expect(Array.from(dataLayer[0] as IArguments)).toEqual(['set', 'user_data', { email: 'ada@example.com' }])
  })

  it('skips user_data when there is no email', () => {
    setUserData(undefined)
    setUserData('   ')
    expect(dataLayer).toHaveLength(0)
  })
})

describe('gtmBootstrap', () => {
  it('sets consent defaults before loading the container', () => {
    const code = gtmBootstrap('GTM-TEST123')
    expect(code.indexOf("'consent', 'default'")).toBeGreaterThan(-1)
    expect(code.indexOf("'consent', 'default'")).toBeLessThan(code.indexOf('gtm.js?id='))
    expect(code).toContain('"GTM-TEST123"')
    expect(code).toContain("event:'gtm.js'")
  })

  it('denies EEA, UK and Switzerland until consent exists', () => {
    for (const region of ['DE', 'FR', 'GB', 'CH']) expect(CONSENT_DENIED_REGIONS).toContain(region)
    expect(CONSENT_DENIED_REGIONS).not.toContain('US')
  })
})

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
