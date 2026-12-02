import { describe, expect, it } from 'vitest'
import { parseUserAgent } from './context'
import { latestByUser, tally } from './breakdown'

describe('parseUserAgent', () => {
  it('reads an iPhone as phone / iOS / Safari', () => {
    expect(
      parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'),
    ).toEqual({ device: 'phone', os: 'iOS', browser: 'Safari' })
  })

  it('reads Android Chrome as phone', () => {
    expect(
      parseUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'),
    ).toEqual({ device: 'phone', os: 'Android', browser: 'Chrome' })
  })

  it('reads a Mac as desktop / macOS / Chrome', () => {
    expect(
      parseUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'),
    ).toEqual({ device: 'desktop', os: 'macOS', browser: 'Chrome' })
  })

  it('treats Android without Mobile as a tablet', () => {
    expect(parseUserAgent('Mozilla/5.0 (Linux; Android 12; SM-X810) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36').device).toBe('tablet')
  })
})

describe('tally', () => {
  it('counts events and unique people, unknown when missing', () => {
    const rows = tally(
      [
        { user_id: 'a', properties: { country: 'NG' } },
        { user_id: 'a', properties: { country: 'NG' } },
        { user_id: 'b', properties: { country: 'GB' } },
        { user_id: 'c', properties: {} },
      ],
      'country',
    )
    expect(rows).toEqual([
      { label: 'NG', n: 2, users: 1 },
      { label: 'GB', n: 1, users: 1 },
      { label: 'Unknown', n: 1, users: 1 },
    ])
  })
})

describe('latestByUser', () => {
  it('keeps the newest row per person', () => {
    const latest = latestByUser([
      { user_id: 'a', created_at: '2026-01-01T00:00:00Z' },
      { user_id: 'a', created_at: '2026-01-03T00:00:00Z' },
      { user_id: 'b', created_at: '2026-01-02T00:00:00Z' },
    ])
    expect(latest.get('a')?.created_at).toBe('2026-01-03T00:00:00Z')
    expect(latest.get('b')?.created_at).toBe('2026-01-02T00:00:00Z')
  })
})
