import { describe, expect, it } from 'vitest'
import { applySeedBoards, seedBoardRecipes } from './seed-boards'

/** A stand-in database that records each update and answers every one with `updated` rows. */
function fakeDb(updated: Record<string, number>) {
  const calls: { patch: Record<string, unknown>; filters: [string, ...unknown[]][] }[] = []
  const db = {
    from: () => ({
      update: (patch: Record<string, unknown>) => {
        const call = { patch, filters: [] as [string, ...unknown[]][] }
        calls.push(call)
        const q: Record<string, unknown> = {}
        for (const name of ['eq', 'in', 'is']) q[name] = (...args: unknown[]) => (call.filters.push([name, ...args]), q)
        q.select = () => {
          const domain = String(call.filters.find(([n]) => n === 'eq')?.[2])
          const n = updated[domain] ?? 0
          return Promise.resolve({ data: Array.from({ length: n }, (_, i) => ({ id: `${domain}-${i}` })), error: null })
        }
        return q
      },
    }),
  } as never
  return { db, calls }
}

describe('applySeedBoards', () => {
  const boards = { 'aia.com': 'https://aia.wd3.myworkdayjobs.com/External', 'hkex.com.hk': 'https://hkex.wd3.myworkdayjobs.com/HKEXCareerPage' }

  it('gives a tracked company its board and queues it, once: only with no hint and no source yet', async () => {
    const { db, calls } = fakeDb({ 'aia.com': 1 })
    expect(await applySeedBoards(db, boards)).toBe(1)
    const aia = calls.find((c) => c.filters.some(([n, , v]) => n === 'eq' && v === 'aia.com'))!
    expect(aia.patch).toMatchObject({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null, discovery_hint: { method: 'workday', config: { tenant: 'aia', site: 'External' } } })
    // An active company already has its source, and one with a hint was handed its board on an earlier day.
    expect(aia.filters).toContainEqual(['in', 'status', ['candidate', 'rejected']])
    expect(aia.filters).toContainEqual(['is', 'discovery_hint', null])
  })

  it('leaves the review reason alone, so the admin queue still says why it was last rejected', async () => {
    const { db, calls } = fakeDb({ 'aia.com': 1 })
    await applySeedBoards(db, boards)
    for (const c of calls) expect(Object.keys(c.patch)).not.toContain('review_reason')
  })

  it('counts only the companies it queued, and skips a board no adapter reads', async () => {
    const { db, calls } = fakeDb({ 'aia.com': 1, 'hkex.com.hk': 1 })
    expect(await applySeedBoards(db, { ...boards, 'example.com': 'https://example.com/careers' })).toBe(2)
    expect(calls).toHaveLength(2)
    expect(seedBoardRecipes({ 'example.com': 'https://example.com/careers' })).toEqual([])
  })
})
