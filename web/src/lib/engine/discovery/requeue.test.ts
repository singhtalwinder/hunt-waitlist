import { describe, expect, it } from 'vitest'
import { REQUEUE_RULES, requeueCandidates, requeueCutoff } from './requeue'

const DAY = 86_400_000
const now = Date.parse('2026-12-10T00:00:00Z')

describe('requeueCutoff', () => {
  it('waits the rule age', () => {
    expect(requeueCutoff({ like: 'x', afterDays: 7 }, now)).toBe('2026-12-03T00:00:00.000Z')
    expect(requeueCutoff({ like: 'x', afterDays: 0.25 }, now)).toBe('2026-12-09T18:00:00.000Z')
  })
  it('re-reads everything for a verdict the engine no longer produces', () => {
    expect(requeueCutoff({ like: 'x', afterDays: 0 }, now)).toBe(new Date(now).toISOString())
  })
  it('re-reads verdicts older than an engine improvement, whatever their age', () => {
    const rule = { like: 'x', afterDays: 30, engineChangedAt: '2026-12-05T06:00:00Z' }
    // 30 days back is Nov 10, but the engine changed on Dec 5, so a Dec 4 verdict is due and a Dec 6 one is not.
    expect(requeueCutoff(rule, now)).toBe('2026-12-05T06:00:00.000Z')
    // Long after the change, age is what counts again.
    expect(requeueCutoff(rule, now + 60 * DAY)).toBe(new Date(now + 30 * DAY).toISOString())
  })
})

describe('REQUEUE_RULES', () => {
  const rule = (reason: string) => REQUEUE_RULES.find((r) => new RegExp(`^${r.like.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`).test(reason))
  it('covers the verdicts that left candidates stuck', () => {
    expect(rule('Evaluation error: cheerio.load() expects a string')).toBeDefined()
    expect(rule('Only 0% of roles look technical')).toBeDefined()
    expect(rule('Job source found but no open roles right now')).toBeDefined()
    expect(rule('Careers page says there are no open roles right now - https://acme.com/careers')).toBeDefined()
    expect(rule('Careers page uses Dayforce, which has no adapter yet - https://acme.com/careers')).toBeDefined()
    expect(rule('No readable job source (it may need a different approach) - https://acme.com/careers')).toBeDefined()
  })
  it('leaves candidates waiting on a person alone', () => {
    expect(rule('Source is a guess (Job links in page HTML); confirm it belongs to Acme')).toBeUndefined()
    expect(rule('Recruitment or staffing agency: listings are for other employers')).toBeUndefined()
  })
})

describe('requeueCandidates', () => {
  it('updates only evaluated candidates matching each rule, older than its cutoff, and counts them', async () => {
    const calls: { table: string; patch: unknown; filters: [string, ...unknown[]][] }[] = []
    const chain = (table: string, patch: unknown) => {
      const call = { table, patch, filters: [] as [string, ...unknown[]][] }
      calls.push(call)
      const q: Record<string, unknown> = {}
      for (const name of ['eq', 'like', 'not', 'lt']) q[name] = (...args: unknown[]) => (call.filters.push([name, ...args]), q)
      q.then = (resolve: (v: unknown) => void) => resolve({ count: 3, error: null })
      return q
    }
    const db = { from: (table: string) => ({ update: (patch: unknown) => chain(table, patch) }) } as never
    const out = await requeueCandidates(db, [{ like: 'A%', afterDays: 1 }, { like: 'B', afterDays: 0 }], now)
    expect(out).toEqual({ 'A%': 3, B: 3 })
    expect(calls[0]).toMatchObject({
      table: 'companies',
      patch: { evaluated_at: null, evaluation_claimed_at: null },
      filters: [['eq', 'status', 'candidate'], ['like', 'review_reason', 'A%'], ['not', 'evaluated_at', 'is', null], ['lt', 'evaluated_at', '2026-12-09T00:00:00.000Z']],
    })
  })
})
