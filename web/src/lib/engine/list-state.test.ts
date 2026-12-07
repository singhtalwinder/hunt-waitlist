import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchAshby } from './ats/ashby'
import { fetchGreenhouse } from './ats/greenhouse'
import { fetchTeamtailor } from './ats/teamtailor'
import { quietIntervalHours } from './health'
import {
  bodyHash,
  bodyUnchanged,
  etagToSend,
  listKey,
  MAX_SKIP_HOURS,
  nextListState,
  readListState,
  withListState,
  withoutListState,
  type ListState,
} from './list-state'
import type { Recipe } from './types'

const HOUR = 3600_000
const NOW = Date.parse('2026-12-07T12:00:00Z')
const recipe: Recipe = { method: 'greenhouse', atsSlug: 'acme', config: {} }
const key = listKey(recipe)

function state(over: Partial<ListState> = {}): ListState {
  return { v: 1, key, fullAt: new Date(NOW - 6 * HOUR).toISOString(), streak: 0, etag: 'W/"abc"', hash: bodyHash('{"jobs":[]}'), ...over }
}

describe('listKey / readListState', () => {
  it('ties the state to the recipe, ignoring the state itself and key order', () => {
    const a = listKey({ method: 'lever', atsSlug: 'x', config: { region: 'eu', b: 1 } })
    expect(listKey({ method: 'lever', atsSlug: 'x', config: { b: 1, region: 'eu' } })).toBe(a)
    expect(listKey({ method: 'lever', atsSlug: 'x', config: { region: 'eu', b: 1, listState: state() } })).toBe(a)
    expect(listKey({ method: 'lever', atsSlug: 'y', config: { region: 'eu', b: 1 } })).not.toBe(a)
    expect(listKey({ method: 'lever', atsSlug: 'x', config: { region: 'us', b: 1 } })).not.toBe(a)
  })

  it('round-trips, and ignores state for another recipe, another version, or garbage', () => {
    const s = state({ streak: 3 })
    expect(readListState(withListState({ region: 'eu' }, s), key)).toEqual(s)
    expect(readListState(withListState({}, s), 'other')).toBeNull()
    expect(readListState({ listState: { ...s, v: 99 } }, key)).toBeNull()
    expect(readListState({ listState: { ...s, fullAt: 'nope' } }, key)).toBeNull()
    expect(readListState({ listState: 'x' }, key)).toBeNull()
    expect(readListState(null, key)).toBeNull()
  })

  it('strips the state from a config without touching the rest', () => {
    expect(withoutListState({ region: 'eu', listState: state() })).toEqual({ region: 'eu' })
    expect(withoutListState({ region: 'eu' })).toEqual({ region: 'eu' })
  })
})

describe('etagToSend', () => {
  it('sends the stored ETag only for methods that honour it, and only until a full read is due', () => {
    expect(etagToSend('greenhouse', state(), NOW)).toBe('W/"abc"')
    expect(etagToSend('workable', state(), NOW)).toBeUndefined()
    expect(etagToSend('greenhouse', null, NOW)).toBeUndefined()
    expect(etagToSend('greenhouse', state({ etag: undefined }), NOW)).toBeUndefined()
    expect(etagToSend('greenhouse', state({ fullAt: new Date(NOW - (MAX_SKIP_HOURS + 1) * HOUR).toISOString() }), NOW)).toBeUndefined()
    expect(etagToSend(null, state(), NOW)).toBeUndefined()
  })
})

describe('bodyUnchanged', () => {
  const body = '{"jobs":[]}'
  it('matches the same body of a single-response board', () => {
    expect(bodyUnchanged('workable', state(), { snapshot: body, complete: true }, NOW)).toBe(true)
  })
  it('does not match a different body, a partial read, or a stale state', () => {
    expect(bodyUnchanged('workable', state(), { snapshot: '{"jobs":[1]}', complete: true }, NOW)).toBe(false)
    expect(bodyUnchanged('workable', state(), { snapshot: body, complete: false }, NOW)).toBe(false)
    expect(bodyUnchanged('workable', state({ fullAt: new Date(NOW - 100 * HOUR).toISOString() }), { snapshot: body, complete: true }, NOW)).toBe(false)
    expect(bodyUnchanged('workable', null, { snapshot: body, complete: true }, NOW)).toBe(false)
  })
  it('never trusts methods whose snapshot is not the whole list', () => {
    for (const m of ['workday', 'smartrecruiters', 'icims', 'jazzhr', 'amazon', 'sitemap', 'html'] as const) {
      expect(bodyUnchanged(m, state(), { snapshot: body, complete: true }, NOW)).toBe(false)
    }
  })
})

describe('nextListState', () => {
  const read = { snapshot: '{"jobs":[]}', complete: true, etag: 'W/"new"' }

  it('stores fresh validators and restarts the clock after a full read', () => {
    const s = nextListState({ key, previous: null, method: 'greenhouse', skipped: false, unchanged: false, read, now: NOW })
    expect(s).toMatchObject({ key, etag: 'W/"new"', hash: bodyHash(read.snapshot), streak: 0, fullAt: new Date(NOW).toISOString() })
  })

  it('counts quiet scrapes and resets when the board changes', () => {
    const quiet = nextListState({ key, previous: state({ streak: 2 }), method: 'greenhouse', skipped: false, unchanged: true, read, now: NOW })
    expect(quiet.streak).toBe(3)
    const changed = nextListState({ key, previous: state({ streak: 9 }), method: 'greenhouse', skipped: false, unchanged: false, read, now: NOW })
    expect(changed.streak).toBe(0)
  })

  it('keeps the validators and the full-read time when a scrape took the shortcut', () => {
    const prev = state({ streak: 1 })
    const s = nextListState({ key, previous: prev, method: 'greenhouse', skipped: true, unchanged: true, read: null, now: NOW })
    expect(s).toEqual({ ...prev, streak: 2 })
  })

  it('stores no validator for a partial read, or a method that cannot use one', () => {
    const partial = nextListState({ key, previous: null, method: 'greenhouse', skipped: false, unchanged: false, read: { ...read, complete: false }, now: NOW })
    expect(partial.etag).toBeUndefined()
    expect(partial.hash).toBeUndefined()
    const workday = nextListState({ key, previous: null, method: 'workday', skipped: false, unchanged: false, read, now: NOW })
    expect(workday.etag).toBeUndefined()
    expect(workday.hash).toBeUndefined()
    const workable = nextListState({ key, previous: null, method: 'workable', skipped: false, unchanged: false, read, now: NOW })
    expect(workable.etag).toBeUndefined()
    expect(workable.hash).toBe(bodyHash(read.snapshot))
  })
})

describe('quietIntervalHours', () => {
  const wanted = { stored: 24, inDemand: true }
  const normal = { stored: 24, inDemand: null }
  it('leaves a board alone until it has been quiet for a few scrapes', () => {
    expect(quietIntervalHours(6, 0, wanted)).toBe(6)
    expect(quietIntervalHours(6, 3, wanted)).toBe(6)
  })
  it('stretches a wanted board to 12 h and no further, so new jobs still show up within half a day', () => {
    expect(quietIntervalHours(6, 4, wanted)).toBe(12)
    expect(quietIntervalHours(6, 12, wanted)).toBe(12)
    expect(quietIntervalHours(6, 500, wanted)).toBe(12)
  })
  it('stretches a normal board to 48 h, then 72 h', () => {
    expect(quietIntervalHours(24, 4, normal)).toBe(48)
    expect(quietIntervalHours(24, 12, normal)).toBe(72)
  })
  it('never shortens an interval, so a board nobody wants stays at 72 h', () => {
    expect(quietIntervalHours(72, 50, { stored: 24, inDemand: false })).toBe(72)
  })
  it('keeps an interval an admin set', () => {
    expect(quietIntervalHours(12, 50, { stored: 12, inDemand: true })).toBe(12)
  })
})

describe('conditional requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stub(responder: (headers: Headers) => Response) {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => responder(new Headers(init.headers)))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  const board = JSON.stringify({ jobs: [{ id: 1, title: 'Engineer', absolute_url: 'https://boards.greenhouse.io/acme/jobs/1', location: { name: 'London' } }] })

  it('returns the ETag on a full read and sends it back on the next', async () => {
    stub((h) =>
      h.get('if-none-match') === 'W/"v1"' ? new Response(null, { status: 304, headers: { ETag: 'W/"v1"' } }) : new Response(board, { status: 200, headers: { ETag: 'W/"v1"' } }),
    )
    const first = await fetchGreenhouse('acme')
    expect(first.pageUnchanged).toBeUndefined()
    expect(first.jobs).toHaveLength(1)
    expect(first.etag).toBe('W/"v1"')

    const second = await fetchGreenhouse('acme', first.etag)
    expect(second.pageUnchanged).toBe(true)
    expect(second.jobs).toEqual([])
    expect(second.etag).toBe('W/"v1"')
  })

  it('reads the board in full when the ETag no longer matches', async () => {
    stub(() => new Response(board, { status: 200, headers: { ETag: 'W/"v2"' } }))
    const res = await fetchGreenhouse('acme', 'W/"v1"')
    expect(res.pageUnchanged).toBeUndefined()
    expect(res.jobs).toHaveLength(1)
    expect(res.etag).toBe('W/"v2"')
  })

  it('does not send If-None-Match without a stored ETag', async () => {
    const mock = stub(() => new Response(board, { status: 200 }))
    await fetchGreenhouse('acme')
    const init = mock.mock.calls[0][1] as RequestInit
    expect(new Headers(init.headers).has('if-none-match')).toBe(false)
    expect(init.cache).toBeUndefined()
  })

  it('asks to revalidate rather than let fetch add Cache-Control: no-cache, which Lever answers with a full 200', async () => {
    const mock = stub(() => new Response(null, { status: 304 }))
    await fetchGreenhouse('acme', 'W/"v1"')
    expect((mock.mock.calls[0][1] as RequestInit).cache).toBe('no-cache')
  })

  it('still treats a 304 nobody asked for as an error', async () => {
    stub(() => new Response(null, { status: 304 }))
    await expect(fetchGreenhouse('acme')).rejects.toThrow()
  })

  it('works for the other JSON and RSS boards', async () => {
    stub(() => new Response(null, { status: 304, headers: { ETag: '"x"' } }))
    expect((await fetchAshby('acme', '"x"')).pageUnchanged).toBe(true)
    expect((await fetchTeamtailor('acme', '"x"')).pageUnchanged).toBe(true)
  })
})
