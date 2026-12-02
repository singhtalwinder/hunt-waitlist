import { beforeAll, describe, expect, it } from 'vitest'
import { unsubscribeUrl, verifyUnsubscribe } from './unsubscribe'

beforeAll(() => {
  process.env.UNSUBSCRIBE_SECRET ??= 'test-unsubscribe-secret'
})

describe('unsubscribe tokens', () => {
  it('signs a candidate id so the email link cannot be forged', () => {
    const url = unsubscribeUrl('11111111-1111-4111-8111-111111111111')
    const parsed = new URL(url)
    expect(parsed.pathname).toBe('/api/unsubscribe')
    expect(verifyUnsubscribe(parsed.searchParams.get('c'), parsed.searchParams.get('t'))).toBe(true)
  })

  it('rejects a swapped id or a junk token', () => {
    const url = new URL(unsubscribeUrl('11111111-1111-4111-8111-111111111111'))
    expect(verifyUnsubscribe('22222222-2222-4222-8222-222222222222', url.searchParams.get('t'))).toBe(false)
    expect(verifyUnsubscribe(url.searchParams.get('c'), 'not-a-token')).toBe(false)
    expect(verifyUnsubscribe(null, null)).toBe(false)
  })
})
