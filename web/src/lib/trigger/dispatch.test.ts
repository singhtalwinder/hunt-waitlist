import { describe, expect, it } from 'vitest'
import { matchRunState, matchTriggerOptions } from './dispatch'

const ID = '11111111-1111-1111-1111-111111111111'

describe('matchTriggerOptions', () => {
  it('makes the first onboarding run idempotent so the matches page can kick it off again', () => {
    expect(matchTriggerOptions(ID, { reason: 'onboarding' })).toEqual({
      idempotencyKey: `onboard-match:${ID}`,
      idempotencyKeyTTL: '1h',
      tags: [`candidate:${ID}`],
    })
  })

  it('lets a retry through with a new key once a minute', () => {
    const now = Date.parse('2026-12-04T09:00:00Z')
    expect(matchTriggerOptions(ID, { reason: 'onboarding', force: true }, now).idempotencyKey).toBe(
      `onboard-match:${ID}:retry:${Math.floor(now / 60_000)}`,
    )
    expect(matchTriggerOptions(ID, { reason: 'onboarding', force: true }, now + 59_000).idempotencyKey).toBe(
      matchTriggerOptions(ID, { reason: 'onboarding', force: true }, now).idempotencyKey,
    )
    expect(matchTriggerOptions(ID, { reason: 'onboarding', force: true }, now + 60_000).idempotencyKey).not.toBe(
      matchTriggerOptions(ID, { reason: 'onboarding', force: true }, now).idempotencyKey,
    )
  })

  it('does not trailing-debounce onboarding: a poll every few seconds would keep resetting it', () => {
    expect(matchTriggerOptions(ID, { reason: 'onboarding' })).not.toHaveProperty('debounce')
  })

  it('treats "Load new jobs" clicks in the same minute as one run', () => {
    const now = Date.parse('2026-12-04T09:00:00Z')
    const first = matchTriggerOptions(ID, { reason: 'nightly' }, now)
    expect(first.idempotencyKey).toBe(`load-new-jobs:${ID}:${Math.floor(now / 60_000)}`)
    expect(matchTriggerOptions(ID, { reason: 'nightly' }, now + 59_000).idempotencyKey).toBe(first.idempotencyKey)
    expect(matchTriggerOptions(ID, { reason: 'nightly' }, now + 60_000).idempotencyKey).not.toBe(first.idempotencyKey)
    expect(first).not.toHaveProperty('debounce')
  })

  it('debounces profile edits so a burst of saves becomes one run', () => {
    expect(matchTriggerOptions(ID, { reason: 'profile' }).debounce).toEqual({
      key: `match:${ID}`,
      delay: '30s',
      mode: 'trailing',
    })
  })
})

describe('matchRunState', () => {
  it('is done only once the run completed', () => {
    expect(matchRunState('COMPLETED')).toBe('done')
  })

  it('is failed once the run is out of retries or was stopped', () => {
    for (const status of ['FAILED', 'CRASHED', 'SYSTEM_FAILURE', 'TIMED_OUT', 'CANCELED', 'EXPIRED']) expect(matchRunState(status)).toBe('failed')
  })

  it('keeps waiting while queued, running, or between retries, and on a status it does not know', () => {
    for (const status of ['QUEUED', 'DEQUEUED', 'EXECUTING', 'WAITING', 'DELAYED', 'PENDING_VERSION', 'SOMETHING_NEW']) expect(matchRunState(status)).toBe('running')
  })
})
