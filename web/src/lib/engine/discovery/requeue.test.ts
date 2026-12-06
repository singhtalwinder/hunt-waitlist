import { describe, expect, it } from 'vitest'
import { ASIA_REREAD_COUNTRIES, LISTED_REREAD_AT, LISTED_REREAD_REASONS, REQUEUE_RULES, requeueAsia, requeueCandidates, requeueCutoff, requeueListed } from './requeue'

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
  /** A stand-in database: selects return `due` (per rule, in order), and every call is recorded. */
  function fakeDb(due: string[][]) {
    const calls: { op: 'select' | 'update'; patch?: unknown; filters: [string, ...unknown[]][] }[] = []
    let selects = 0
    const query = (op: 'select' | 'update', patch?: unknown) => {
      const call = { op, patch, filters: [] as [string, ...unknown[]][] }
      calls.push(call)
      const result = op === 'select' ? { data: (due[selects++] ?? []).map((id) => ({ id })), error: null } : { data: null, error: null }
      const q: Record<string, unknown> = {}
      for (const name of ['eq', 'like', 'not', 'lt', 'order', 'limit', 'in']) q[name] = (...args: unknown[]) => (call.filters.push([name, ...args]), q)
      q.then = (resolve: (v: unknown) => void) => resolve(result)
      return q
    }
    const db = { from: () => ({ select: () => query('select'), update: (patch: unknown) => query('update', patch) }) } as never
    return { db, calls }
  }

  it('selects due candidates per rule, oldest first, then re-queues exactly those', async () => {
    const { db, calls } = fakeDb([['a', 'b', 'c'], ['d']])
    const out = await requeueCandidates(db, [{ like: 'A%', afterDays: 1 }, { like: 'B', afterDays: 0 }], now, 100)
    expect(out).toEqual({ 'A%': 3, B: 1 })
    expect(calls[0]).toMatchObject({
      op: 'select',
      filters: [['eq', 'status', 'candidate'], ['like', 'review_reason', 'A%'], ['not', 'evaluated_at', 'is', null], ['lt', 'evaluated_at', '2026-12-09T00:00:00.000Z'], ['order', 'evaluated_at', { ascending: true }], ['limit', 100]],
    })
    expect(calls[1]).toMatchObject({ op: 'update', patch: { evaluated_at: null, evaluation_claimed_at: null }, filters: [['in', 'id', ['a', 'b', 'c']]] })
  })

  it('stops at the per-run cap, so a class of verdicts that all became stale is spread over several runs', async () => {
    const { db, calls } = fakeDb([['a', 'b'], ['c', 'd']])
    const out = await requeueCandidates(db, [{ like: 'A%', afterDays: 1 }, { like: 'B', afterDays: 1 }, { like: 'C', afterDays: 1 }], now, 3)
    // Rule A takes 2 of the 3 places, rule B is asked for only the 1 left, and rule C gets none.
    expect(out['A%']).toBe(2)
    expect(calls.filter((c) => c.op === 'select').map((c) => c.filters.at(-1))).toEqual([['limit', 3], ['limit', 1]])
    expect(out.C).toBe(0)
  })
})

describe('requeueListed', () => {
  function fakeDb(due: string[]) {
    const calls: { op: 'select' | 'update'; patch?: unknown; filters: [string, ...unknown[]][] }[] = []
    const query = (op: 'select' | 'update', patch?: unknown) => {
      const call = { op, patch, filters: [] as [string, ...unknown[]][] }
      calls.push(call)
      const result = op === 'select' ? { data: due.map((id) => ({ id })), error: null } : { data: null, error: null }
      const q: Record<string, unknown> = {}
      for (const name of ['eq', 'or', 'not', 'lt', 'order', 'limit', 'in']) q[name] = (...args: unknown[]) => (call.filters.push([name, ...args]), q)
      q.then = (resolve: (v: unknown) => void) => resolve(result)
      return q
    }
    return { db: { from: () => ({ select: () => query('select'), update: (patch: unknown) => query('update', patch) }) } as never, calls }
  }

  it('reads only listed companies, candidates and rejected alike, judged before they got the heavy read', async () => {
    const { db, calls } = fakeDb(['a', 'b'])
    expect(await requeueListed(db, 5)).toBe(2)
    const [select, update] = calls
    expect(select.filters).toContainEqual(['eq', 'listed', true])
    expect(select.filters).toContainEqual(['in', 'status', ['candidate', 'rejected']])
    expect(select.filters).toContainEqual(['lt', 'evaluated_at', LISTED_REREAD_AT])
    expect(select.filters).toContainEqual(['limit', 5])
    // A rejected company has to become a candidate again, or the evaluation queue never reads it.
    expect(update.patch).toEqual({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null })
    expect(update.filters).toContainEqual(['in', 'id', ['a', 'b']])
  })

  it('asks for the verdicts a heavier read can overturn, in the wildcard PostgREST filters use', async () => {
    const { db, calls } = fakeDb([])
    await requeueListed(db)
    const or = calls[0].filters.find(([name]) => name === 'or')?.[1] as string
    expect(or.split(',')).toHaveLength(LISTED_REREAD_REASONS.length)
    expect(or).toContain('review_reason.like.Site unreachable*')
    expect(or).toContain('review_reason.like.None of the * roles has a usable location*')
    expect(or).not.toContain('%')
  })

  it('writes nothing when nothing is due', async () => {
    const { db, calls } = fakeDb([])
    expect(await requeueListed(db)).toBe(0)
    expect(calls.map((c) => c.op)).toEqual(['select'])
  })

  it('leaves "no open roles" and agencies alone: a heavier read does not change those', () => {
    const wanted = (reason: string) => LISTED_REREAD_REASONS.some((like) => new RegExp(`^${like.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}`).test(reason))
    expect(wanted('Site unreachable')).toBe(true)
    expect(wanted('None of the 28 roles has a usable location')).toBe(true)
    expect(wanted('Job source found but no open roles right now')).toBe(false)
    expect(wanted('Recruitment or staffing agency: listings are for other employers')).toBe(false)
  })
})

describe('requeueAsia', () => {
  function fakeDb(due: string[]) {
    const calls: { op: 'select' | 'update'; patch?: unknown; filters: [string, ...unknown[]][] }[] = []
    const query = (op: 'select' | 'update', patch?: unknown) => {
      const call = { op, patch, filters: [] as [string, ...unknown[]][] }
      calls.push(call)
      const result = op === 'select' ? { data: due.map((id) => ({ id })), error: null } : { data: null, error: null }
      const q: Record<string, unknown> = {}
      for (const name of ['or', 'not', 'lt', 'order', 'limit', 'in']) q[name] = (...args: unknown[]) => (call.filters.push([name, ...args]), q)
      q.then = (resolve: (v: unknown) => void) => resolve(result)
      return q
    }
    return { db: { from: () => ({ select: () => query('select'), update: (patch: unknown) => query('update', patch) }) } as never, calls }
  }

  it('puts Hong Kong and China employers, listed or not, back as candidates', async () => {
    expect(ASIA_REREAD_COUNTRIES).toEqual(expect.arrayContaining(['HK', 'CN', 'TW', 'MO']))
    const { db, calls } = fakeDb(['a', 'b'])
    expect(await requeueAsia(db, 4)).toBe(2)
    const [select, update] = calls
    expect(select.filters).toContainEqual(['in', 'status', ['candidate', 'rejected']])
    expect(select.filters).toContainEqual(['lt', 'evaluated_at', LISTED_REREAD_AT])
    expect(select.filters).toContainEqual(['limit', 4])
    // Not restricted to listed companies: Cathay, AIA and HKEX were seeded, not found on an exchange list.
    expect(select.filters.some(([name, arg]) => name === 'eq' && arg === 'listed')).toBe(false)
    const ors = select.filters.filter(([name]) => name === 'or').map(([, arg]) => arg as string)
    expect(ors).toHaveLength(2)
    expect(ors[0]).toContain('review_reason.like.Site unreachable*')
    expect(ors[1]).toContain('country.in.(HK,MO,CN')
    expect(ors[1]).toContain('hq_country.in.(HK,MO,CN')
    expect(ors[1]).toContain('and(discovered_from.eq.industry_seeds,region.eq.other)')
    expect(update.patch).toEqual({ status: 'candidate', evaluated_at: null, evaluation_claimed_at: null })
    expect(update.filters).toContainEqual(['in', 'id', ['a', 'b']])
  })

  it('writes nothing when nothing is due', async () => {
    const { db, calls } = fakeDb([])
    expect(await requeueAsia(db)).toBe(0)
    expect(calls.map((c) => c.op)).toEqual(['select'])
  })
})
