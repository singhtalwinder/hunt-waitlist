import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrapeError } from './errors'
import type { ListState } from './list-state'
import { bodyHash, listKey } from './list-state'
import { emptyJob, type ExtractResult } from './types'

const runExtractor = vi.fn<(recipe: unknown, options?: { etag?: string }) => Promise<ExtractResult>>()
vi.mock('./extract', () => ({ runExtractor: (...args: [unknown, { etag?: string }?]) => runExtractor(...args) }))
vi.mock('./snapshot', () => ({ uploadSnapshot: async () => null }))

const { scrapeCompany } = await import('./scrape')

const HOUR = 3600_000
type Row = Record<string, unknown>

interface World {
  company: Row
  source: Row
  jobs: Row[]
  writes: { table: string; op: string; payload: unknown }[]
  rpcs: { name: string; args: Record<string, unknown> }[]
}

/** Just enough of the Supabase client for one scrape: reads come from `world`, writes are recorded and applied. */
function fakeDb(world: World) {
  let nextId = 1
  const builder = (table: string) => {
    let op = 'select'
    let payload: unknown
    let head = false
    let selectAfterWrite = false
    const rows = (): Row[] => (table === 'jobs' ? world.jobs : table === 'company_sources' ? [world.source] : table === 'companies' ? [world.company] : [])
    const b: Record<string, unknown> = {}
    for (const name of ['eq', 'neq', 'order', 'range', 'limit', 'in', 'is']) b[name] = () => b
    b.select = (_cols?: string, opts?: { head?: boolean }) => {
      if (opts?.head) head = true
      if (op !== 'select') selectAfterWrite = true
      return b
    }
    b.single = async () => ({ data: rows()[0] ?? null, error: null })
    b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null })
    b.update = (p: unknown) => ((op = 'update'), (payload = p), b)
    b.upsert = (p: unknown) => ((op = 'upsert'), (payload = p), b)
    b.insert = (p: unknown) => ((op = 'insert'), (payload = p), b)
    b.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => {
      let result: unknown
      if (op === 'select') {
        result = head ? { count: world.jobs.filter((j) => j.status !== 'closed').length, data: null, error: null } : { data: rows(), error: null }
      } else {
        world.writes.push({ table, op, payload })
        if (table === 'company_sources' && op === 'update') Object.assign(world.source, payload)
        if (table === 'companies' && op === 'update') Object.assign(world.company, payload)
        let data: unknown = null
        if (table === 'jobs' && op === 'upsert') {
          const inserted: Row[] = (payload as Row[]).map((r) => ({ ...r, id: `job-${nextId++}`, status: 'active' }))
          world.jobs.push(...inserted)
          data = inserted.map((r) => ({ id: r.id, url: r.url }))
        }
        result = { data: selectAfterWrite ? data : null, error: null }
      }
      return Promise.resolve(result).then(resolve, reject)
    }
    return b
  }
  return {
    from: (table: string) => builder(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      world.rpcs.push({ name, args })
      return { data: 0, error: null }
    },
  } as never
}

function newWorld(over: { company?: Row; source?: Row } = {}): World {
  return {
    company: {
      id: 'c1',
      health: 'healthy',
      consecutive_failures: 0,
      scrape_interval_hours: 24,
      in_demand: true,
      last_good_job_count: null,
      last_scraped_at: null,
      last_content_hash: null,
      ...over.company,
    },
    source: { id: 's1', method: 'greenhouse', ats_slug: 'acme', url: null, config: {}, failures: 0, ...over.source },
    jobs: [],
    writes: [],
    rpcs: [],
  }
}

const job = (n: number) => emptyJob({ externalId: String(n), url: `https://boards.greenhouse.io/acme/jobs/${n}`, title: `Engineer ${n}`, location: 'London' })
const fullRead = (n: number, over: Partial<ExtractResult> = {}): ExtractResult => ({
  jobs: Array.from({ length: n }, (_, i) => job(i + 1)),
  snapshot: `body-${n}`,
  snapshotType: 'json',
  complete: true,
  etag: 'W/"e1"',
  ...over,
})
const notModified = (): ExtractResult => ({ jobs: [], snapshot: '', snapshotType: 'json', complete: true, pageUnchanged: true, etag: 'W/"e1"' })

const stateOf = (w: World): ListState => (w.source.config as { listState: ListState }).listState
const jobWrites = (w: World) => w.writes.filter((x) => x.table === 'jobs')
const scrape = (w: World) => scrapeCompany(fakeDb(w), 'c1')
const hoursUntilNext = (w: World) => (Date.parse(String(w.company.next_scrape_at)) - Date.now()) / HOUR

beforeEach(() => runExtractor.mockReset())

describe('scrape with a stored list state', () => {
  it('reads a board in full the first time and stores its validators', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    const outcome = await scrape(w)

    expect(runExtractor.mock.calls[0][1]?.etag).toBeUndefined()
    expect(outcome.status).toBe('success')
    expect(outcome.jobsNew).toBe(2)
    expect(stateOf(w)).toMatchObject({ v: 1, etag: 'W/"e1"', hash: bodyHash('body-2'), streak: 0 })
    expect(stateOf(w).key).toBe(listKey({ method: 'greenhouse', atsSlug: 'acme', url: null, config: {} }))
    expect(hoursUntilNext(w)).toBeCloseTo(6, 0)
  })

  it('on "not modified" skips the diff, marks the jobs seen, and strikes nothing', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    // Pretend the full read was ten hours ago: a shortcut must not move that time, or the forced full read never comes.
    const fullAt = new Date(Date.now() - 10 * HOUR).toISOString()
    w.source.config = { listState: { ...stateOf(w), fullAt } }
    w.writes.length = 0
    w.rpcs.length = 0

    runExtractor.mockResolvedValueOnce(notModified())
    const outcome = await scrape(w)

    expect(runExtractor.mock.calls[1][1]?.etag).toBe('W/"e1"')
    expect(outcome.status).toBe('unchanged')
    expect(outcome.jobsFound).toBe(2)
    expect(outcome.jobsMissing).toBe(0)
    expect(jobWrites(w)).toEqual([])
    expect(w.rpcs.filter((r) => r.name === 'mark_jobs_missing')).toEqual([])
    expect(w.rpcs.find((r) => r.name === 'mark_jobs_seen')?.args.p_ids).toHaveLength(2)
    expect(stateOf(w)).toMatchObject({ etag: 'W/"e1"', streak: 1, fullAt })
    expect(w.company.health).toBe('healthy')
  })

  it('does not close or strike jobs when the server says "not modified" for an empty-looking result', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(12))
    await scrape(w)
    w.writes.length = 0
    runExtractor.mockResolvedValueOnce(notModified())
    const outcome = await scrape(w)
    // A real empty read of a 12-job board is "suspect_empty"; "not modified" must not be mistaken for it.
    expect(outcome.status).toBe('unchanged')
    expect(w.jobs.every((j) => j.status === 'active')).toBe(true)
  })

  it('skips the diff for a board without ETags when the body is the one already diffed', async () => {
    const w = newWorld({ source: { method: 'workable' } })
    runExtractor.mockResolvedValueOnce(fullRead(3, { etag: undefined }))
    await scrape(w)
    const fullAt = new Date(Date.now() - 10 * HOUR).toISOString()
    w.source.config = { listState: { ...stateOf(w), fullAt } }
    w.writes.length = 0
    w.rpcs.length = 0

    // The same body, but the parse comes back empty: a diff would call that a suspect empty list.
    runExtractor.mockResolvedValueOnce(fullRead(3, { jobs: [], etag: undefined, snapshot: 'body-3' }))
    const outcome = await scrape(w)

    expect(runExtractor.mock.calls[1][1]?.etag).toBeUndefined()
    expect(outcome.status).toBe('unchanged')
    expect(outcome.jobsFound).toBe(3)
    expect(jobWrites(w)).toEqual([])
    expect(stateOf(w)).toMatchObject({ streak: 1, fullAt })
  })

  it('diffs in full when the body changed', async () => {
    const w = newWorld({ source: { method: 'workable' } })
    runExtractor.mockResolvedValueOnce(fullRead(2, { etag: undefined }))
    await scrape(w)
    runExtractor.mockResolvedValueOnce(fullRead(3, { etag: undefined }))
    const outcome = await scrape(w)
    expect(outcome.status).toBe('success')
    expect(outcome.jobsNew).toBe(1)
    expect(stateOf(w)).toMatchObject({ hash: bodyHash('body-3'), streak: 0 })
  })

  it('forces a full read once the last one is older than three days, and then restarts the clock', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    const stale: ListState = { ...stateOf(w), fullAt: new Date(Date.now() - 80 * HOUR).toISOString(), streak: 6 }
    w.source.config = { listState: stale }

    runExtractor.mockResolvedValueOnce(fullRead(2))
    const outcome = await scrape(w)

    expect(runExtractor.mock.calls[1][1]?.etag).toBeUndefined()
    expect(outcome.status).toBe('unchanged')
    expect(Date.now() - Date.parse(stateOf(w).fullAt)).toBeLessThan(HOUR)
    expect(stateOf(w).streak).toBe(7)
  })

  it('ignores stored state that belongs to another recipe', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    w.source.ats_slug = 'other'
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    expect(runExtractor.mock.calls[1][1]?.etag).toBeUndefined()
  })

  it('stretches a wanted board that stays quiet, and snaps back when it changes', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    w.source.config = { listState: { ...stateOf(w), streak: 3 } }

    runExtractor.mockResolvedValueOnce(notModified())
    await scrape(w)
    expect(stateOf(w).streak).toBe(4)
    expect(hoursUntilNext(w)).toBeCloseTo(12, 0)

    runExtractor.mockResolvedValueOnce(fullRead(3, { etag: 'W/"e2"' }))
    const outcome = await scrape(w)
    expect(outcome.status).toBe('success')
    expect(stateOf(w)).toMatchObject({ streak: 0, etag: 'W/"e2"' })
    expect(hoursUntilNext(w)).toBeCloseTo(6, 0)
  })

  it('leaves an interval an admin set alone however quiet the board is', async () => {
    const w = newWorld({ company: { scrape_interval_hours: 12 } })
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    w.source.config = { listState: { ...stateOf(w), streak: 50 } }
    runExtractor.mockResolvedValueOnce(notModified())
    await scrape(w)
    expect(hoursUntilNext(w)).toBeCloseTo(12, 0)
  })

  it('keeps the stored state when a scrape fails, so the next one reads the board again', async () => {
    const w = newWorld()
    runExtractor.mockResolvedValueOnce(fullRead(2))
    await scrape(w)
    const before = JSON.stringify(w.source.config)

    runExtractor.mockRejectedValueOnce(new ScrapeError('network', 'boom'))
    const outcome = await scrape(w)
    expect(outcome.status).toBe('error')
    expect(JSON.stringify(w.source.config)).toBe(before)
    expect(w.source.failures).toBe(1)
  })

  it('does not track state for rendered pages', async () => {
    const w = newWorld({ source: { method: 'browser', ats_slug: null, url: 'https://acme.test/careers' } })
    runExtractor.mockResolvedValueOnce(fullRead(2, { etag: undefined }))
    await scrape(w)
    expect(w.source.config).toEqual({})
  })
})
