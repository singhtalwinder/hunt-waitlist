import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmbeddingBatchStatus } from '@/lib/ai/batch'
import type { ServiceClient } from '@/lib/supabase/service'
import type { EmbedFilter } from './embed-filter'
import { embeddingText, embeddingTextHash } from './embedding-text'

const batchApi = vi.hoisted(() => ({ createEmbeddingBatch: vi.fn(), getEmbeddingBatch: vi.fn() }))
vi.mock('@/lib/ai/batch', async (original) => ({ ...(await original<typeof import('@/lib/ai/batch')>()), ...batchApi }))

const { collectEmbeddingBatches, submitEmbeddingBatches } = await import('./embeddings')

// A row can hold any column of any table; the fake does not care which.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>

/** Just enough of the Supabase query builder for the tables and calls the embedding batches use. */
class FakeDb {
  tables: Record<string, Row[]> = { job_embedding_claims: [], embedding_batches: [], jobs: [] }
  queue: Row[] = []
  rpcCalls: Array<{ name: string; args: Row }> = []

  from(table: string) {
    return new Query(this, table)
  }

  rpc(name: string, args: Row) {
    this.rpcCalls.push({ name, args })
    const claimed = new Set(this.tables.job_embedding_claims.map((c) => c.job_id))
    const rows = this.queue.filter((r) => !claimed.has(r.id)).slice(0, args.p_limit)
    return Promise.resolve({ data: rows, error: null })
  }
}

class Query implements PromiseLike<{ data: Row[] | null; error: null; count: number | null }> {
  private op: 'select' | 'delete' | 'update' | 'upsert' | 'insert' = 'select'
  private values: Row | Row[] = []
  private options: Row = {}
  private tests: Array<(r: Row) => boolean> = []
  private ordering: { col: string; asc: boolean } | null = null
  private window: [number, number] | null = null
  private cap: number | null = null
  private returning = false
  constructor(
    private db: FakeDb,
    private table: string,
  ) {}

  /** Columns are ignored: rows come back whole. After a write this asks for the written rows back. */
  select(cols?: string) {
    void cols
    this.returning = true
    return this
  }
  delete(options: Row = {}) {
    this.op = 'delete'
    this.options = options
    return this
  }
  update(values: Row) {
    this.op = 'update'
    this.values = values
    return this
  }
  upsert(values: Row[], options: Row = {}) {
    this.op = 'upsert'
    this.values = values
    this.options = options
    return this
  }
  insert(values: Row | Row[]) {
    this.op = 'insert'
    this.values = values
    return this
  }
  eq(col: string, v: unknown) {
    this.tests.push((r) => r[col] === v)
    return this
  }
  neq(col: string, v: unknown) {
    this.tests.push((r) => r[col] !== v)
    return this
  }
  in(col: string, vs: unknown[]) {
    this.tests.push((r) => vs.includes(r[col]))
    return this
  }
  like(col: string, pattern: string) {
    const prefix = pattern.replace(/%$/, '')
    this.tests.push((r) => String(r[col]).startsWith(prefix))
    return this
  }
  lt(col: string, v: string) {
    this.tests.push((r) => String(r[col]) < v)
    return this
  }
  gte(col: string, v: string) {
    this.tests.push((r) => String(r[col]) >= v)
    return this
  }
  order(col: string, o: { ascending?: boolean } = {}) {
    this.ordering = { col, asc: o.ascending !== false }
    return this
  }
  limit(n: number) {
    this.cap = n
    return this
  }
  range(from: number, to: number) {
    this.window = [from, to]
    return this
  }

  then<R1, R2>(ok?: (v: { data: Row[] | null; error: null; count: number | null }) => R1 | PromiseLike<R1>, bad?: (e: unknown) => R2 | PromiseLike<R2>) {
    return Promise.resolve(this.run()).then(ok, bad)
  }

  private run() {
    const rows = this.db.tables[this.table]
    const matching = () => rows.filter((r) => this.tests.every((t) => t(r)))
    if (this.op === 'insert') {
      rows.push(...(Array.isArray(this.values) ? this.values : [this.values]).map((r) => ({ ...r })))
      return { data: null, error: null, count: null }
    }
    if (this.op === 'upsert') {
      const key = this.options.onConflict as string
      const added: Row[] = []
      for (const r of this.values as Row[]) {
        const at = rows.findIndex((x) => x[key] === r[key])
        if (at >= 0 && this.options.ignoreDuplicates) continue
        if (at >= 0) rows[at] = { ...rows[at], ...r }
        else rows.push({ ...r })
        added.push(r)
      }
      return { data: this.returning ? added.map((r) => ({ ...r })) : null, error: null, count: null }
    }
    if (this.op === 'update') {
      const hit = matching()
      for (const r of hit) Object.assign(r, this.values)
      return { data: null, error: null, count: hit.length }
    }
    if (this.op === 'delete') {
      const hit = new Set(matching())
      this.db.tables[this.table] = rows.filter((r) => !hit.has(r))
      return { data: null, error: null, count: this.options.count ? hit.size : null }
    }
    let out = matching()
    if (this.ordering) {
      const { col, asc } = this.ordering
      out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1))
    }
    if (this.window) out = out.slice(this.window[0], this.window[1] + 1)
    if (this.cap !== null) out = out.slice(0, this.cap)
    return { data: out.map((r) => ({ ...r })), error: null, count: null }
  }
}

const asDb = (db: FakeDb) => db as unknown as ServiceClient
const filters: EmbedFilter[] = [{ countries: ['GB'], scopes: [], regions: null, workplaces: null, seniorities: null, families: null, employment_types: null, exclude_industries: null }]
const jobRow = (id: string) => ({ id, title: `Job ${id}`, description: 'desc', location_raw: 'London', skills: ['excel'], seniority: 'mid', role_family: 'finance', company_name: 'Acme' })
const textOf = (id: string) => embeddingText({ ...jobRow(id) }, 'Acme')
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
const status = (state: EmbeddingBatchStatus['state'], answers: EmbeddingBatchStatus['answers'] = []): EmbeddingBatchStatus => ({ name: 'batches/b1', state, answers })
const answer = (key: string, values: number[] | null = [3, 4]) => ({ key, values, tokens: 800, error: values ? null : 'no embedding' })

beforeEach(() => {
  batchApi.createEmbeddingBatch.mockReset()
  batchApi.getEmbeddingBatch.mockReset()
})

describe('submitEmbeddingBatches', () => {
  it('claims the next jobs, sends them as one batch, logs it and names the claims after it', async () => {
    const db = new FakeDb()
    db.queue = [jobRow('a'), jobRow('b')]
    batchApi.createEmbeddingBatch.mockResolvedValue('batches/b1')

    const stats = await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 10_000, filters })

    expect(stats).toMatchObject({ budget: 10_000, picked: 2, submitted: 2, batches: ['batches/b1'] })
    const [model, , items, options] = batchApi.createEmbeddingBatch.mock.calls[0]
    expect(model).toBe('gemini-embedding-2')
    expect(items).toEqual([{ key: 'a', text: textOf('a') }, { key: 'b', text: textOf('b') }])
    expect(options).toEqual({ taskType: 'RETRIEVAL_DOCUMENT', dimensions: 768 })
    expect(db.tables.embedding_batches).toMatchObject([{ name: 'batches/b1', size: 2 }])
    expect(db.tables.job_embedding_claims.map((c) => [c.job_id, c.batch, c.text_hash])).toEqual([
      ['a', 'batches/b1', embeddingTextHash(textOf('a'))],
      ['b', 'batches/b1', embeddingTextHash(textOf('b'))],
    ])
    expect(db.rpcCalls[0].args.p_candidates).toEqual(filters)
  })

  it('sends nothing, and asks nothing, when the daily cap is used up', async () => {
    const db = new FakeDb()
    db.queue = [jobRow('a')]
    db.tables.embedding_batches = [{ name: 'batches/old', size: 9_000, created_at: hoursAgo(2) }]

    const stats = await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 9_000, filters })

    expect(stats).toMatchObject({ budget: 0, submitted: 0 })
    expect(db.rpcCalls).toHaveLength(0)
    expect(batchApi.createEmbeddingBatch).not.toHaveBeenCalled()
  })

  it('counts only the last 24 hours against the cap, and only takes what is left of it', async () => {
    const db = new FakeDb()
    db.queue = ['a', 'b', 'c', 'd'].map(jobRow)
    db.tables.embedding_batches = [
      { name: 'batches/yesterday', size: 5_000, created_at: hoursAgo(30) },
      { name: 'batches/today', size: 2, created_at: hoursAgo(1) },
    ]
    batchApi.createEmbeddingBatch.mockResolvedValue('batches/b1')

    const stats = await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 5, filters })

    expect(stats.budget).toBe(3)
    expect(stats.submitted).toBe(3)
  })

  it('embeds nothing when no candidate wants anything', async () => {
    const db = new FakeDb()
    db.queue = [jobRow('a')]
    const stats = await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 10_000, filters: [] })
    expect(stats.submitted).toBe(0)
    expect(db.rpcCalls).toHaveLength(0)
  })

  it('releases its claims when Google refuses the batch, so the jobs are tried again', async () => {
    const db = new FakeDb()
    db.queue = [jobRow('a'), jobRow('b')]
    batchApi.createEmbeddingBatch.mockRejectedValue(new Error('Gemini batch API 500'))

    await expect(submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 10_000, filters })).rejects.toThrow('500')

    expect(db.tables.job_embedding_claims).toEqual([])
    expect(db.tables.embedding_batches).toEqual([])
  })

  it('does not send a job another run already claimed', async () => {
    const db = new FakeDb()
    db.queue = [jobRow('a'), jobRow('b')]
    db.tables.job_embedding_claims = [{ job_id: 'a', batch: 'batches/other', text_hash: 'h', claimed_at: hoursAgo(1) }]
    batchApi.createEmbeddingBatch.mockResolvedValue('batches/b1')

    await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 10_000, filters })

    expect(batchApi.createEmbeddingBatch.mock.calls[0][2].map((i: { key: string }) => i.key)).toEqual(['b'])
    expect(db.tables.job_embedding_claims.find((c) => c.job_id === 'a')?.batch).toBe('batches/other')
  })

  it('puts back a claim that never became a batch once it is stale', async () => {
    const db = new FakeDb()
    db.tables.job_embedding_claims = [
      { job_id: 'stale', batch: 'claiming', text_hash: 'h', claimed_at: hoursAgo(1) },
      { job_id: 'fresh', batch: 'claiming', text_hash: 'h', claimed_at: new Date().toISOString() },
    ]
    await submitEmbeddingBatches(asDb(db), { limit: 3000, dailyCap: 10_000, filters })
    expect(db.tables.job_embedding_claims.map((c) => c.job_id)).toEqual(['fresh'])
  })
})

describe('collectEmbeddingBatches', () => {
  const claim = (job_id: string, batch = 'batches/b1', claimedHoursAgo = 1) => ({ job_id, batch, text_hash: `hash-${job_id}`, claimed_at: hoursAgo(claimedHoursAgo) })
  const seedJobs = (db: FakeDb, ...ids: string[]) => (db.tables.jobs = ids.map((id) => ({ id, embedding: null, embedding_hash: null })))

  it('leaves a batch that is still running alone', async () => {
    const db = new FakeDb()
    db.tables.job_embedding_claims = [claim('a')]
    batchApi.getEmbeddingBatch.mockResolvedValue(status('running'))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats).toMatchObject({ checked: 1, stillRunning: 1, stored: 0 })
    expect(db.tables.job_embedding_claims).toHaveLength(1)
  })

  it('stores each vector normalised, with the hash of the text that was sent, and drops the claims', async () => {
    const db = new FakeDb()
    seedJobs(db, 'a', 'b')
    db.tables.job_embedding_claims = [claim('a'), claim('b')]
    batchApi.getEmbeddingBatch.mockResolvedValue(status('succeeded', [answer('a', [3, 4]), answer('b', [0, 5])]))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats).toMatchObject({ finished: 1, stored: 2, released: 0, deferred: 0, tokens: 1600 })
    expect(stats.costUsd).toBeCloseTo((1600 * 0.2) / 1e6 / 2)
    expect(db.tables.jobs.find((j) => j.id === 'a')).toMatchObject({ embedding: '[0.6,0.8]', embedding_hash: 'hash-a' })
    expect(db.tables.jobs.find((j) => j.id === 'b')).toMatchObject({ embedding: '[0,1]', embedding_hash: 'hash-b' })
    expect(db.tables.job_embedding_claims).toEqual([])
  })

  it('throws away a vector for a job that was re-enriched while its batch was out', async () => {
    const db = new FakeDb()
    seedJobs(db, 'a', 'b')
    db.tables.job_embedding_claims = [claim('b')] // a's claim was deleted by enrichment
    batchApi.getEmbeddingBatch.mockResolvedValue(status('succeeded', [answer('a'), answer('b')]))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats.stored).toBe(1)
    expect(db.tables.jobs.find((j) => j.id === 'a')?.embedding).toBeNull()
    expect(db.tables.jobs.find((j) => j.id === 'b')?.embedding).not.toBeNull()
  })

  it('releases jobs the batch left out or could not embed, so they are sent again', async () => {
    const db = new FakeDb()
    seedJobs(db, 'a', 'b', 'c')
    db.tables.job_embedding_claims = [claim('a'), claim('b'), claim('c')]
    batchApi.getEmbeddingBatch.mockResolvedValue(status('succeeded', [answer('a'), answer('b', null)]))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats).toMatchObject({ stored: 1, released: 2 })
    expect(db.tables.job_embedding_claims).toEqual([])
    expect(db.tables.jobs.filter((j) => j.embedding).map((j) => j.id)).toEqual(['a'])
  })

  it.each(['failed', 'cancelled', 'expired'] as const)('releases every job of a batch that %s', async (state) => {
    const db = new FakeDb()
    db.tables.job_embedding_claims = [claim('a'), claim('b'), claim('other', 'batches/b2')]
    batchApi.getEmbeddingBatch.mockResolvedValue(status(state))

    const stats = await collectEmbeddingBatches(asDb(db), { maxBatches: 1 })

    expect(stats.released).toBe(2)
    expect(db.tables.job_embedding_claims.map((c) => c.job_id)).toEqual(['other'])
  })

  it('releases claims older than Google keeps a batch, without asking about them', async () => {
    const db = new FakeDb()
    db.tables.job_embedding_claims = [claim('old', 'batches/ancient', 50), claim('new')]
    batchApi.getEmbeddingBatch.mockResolvedValue(status('running'))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats.released).toBe(1)
    expect(batchApi.getEmbeddingBatch).toHaveBeenCalledTimes(1)
    expect(db.tables.job_embedding_claims.map((c) => c.job_id)).toEqual(['new'])
  })

  it('stops when out of credit and leaves the claims for later', async () => {
    const db = new FakeDb()
    db.tables.job_embedding_claims = [claim('a')]
    batchApi.getEmbeddingBatch.mockRejectedValue(new Error('Gemini batch API 429: RESOURCE_EXHAUSTED'))

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats.outOfCredit).toBe(true)
    expect(db.tables.job_embedding_claims).toHaveLength(1)
  })

  it('skips a batch it cannot read and carries on with the next', async () => {
    const db = new FakeDb()
    seedJobs(db, 'b')
    db.tables.job_embedding_claims = [claim('a', 'batches/b1', 3), claim('b', 'batches/b2', 2)]
    batchApi.getEmbeddingBatch.mockImplementation(async (name: string) => {
      if (name === 'batches/b1') throw new Error('socket hang up')
      return { name, state: 'succeeded', answers: [answer('b')] }
    })

    const stats = await collectEmbeddingBatches(asDb(db))

    expect(stats.stored).toBe(1)
    expect(stats.lastError).toContain('socket hang up')
    expect(db.tables.job_embedding_claims.map((c) => c.job_id)).toEqual(['a'])
  })

  it('leaves what it ran out of time for stays claimed, and the next run finishes it', async () => {
    const db = new FakeDb()
    const ids = Array.from({ length: 250 }, (_, i) => `j${String(i).padStart(3, '0')}`)
    seedJobs(db, ...ids)
    db.tables.job_embedding_claims = ids.map((id) => claim(id))
    batchApi.getEmbeddingBatch.mockResolvedValue(status('succeeded', ids.map((id) => answer(id))))

    // The clock jumps an hour once the first vector is stored, so the run is out of time after its first part of 100.
    const realNow = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => (db.tables.jobs.some((j) => j.embedding) ? realNow() + 3_600_000 : realNow()))
    const first = await collectEmbeddingBatches(asDb(db), { deadlineMs: 60_000 })
    vi.restoreAllMocks()

    expect(first.stored).toBe(100)
    expect(first.deferred).toBe(150)
    expect(db.tables.job_embedding_claims).toHaveLength(150)

    const second = await collectEmbeddingBatches(asDb(db))
    expect(second.deferred).toBe(0)
    expect(first.stored + second.stored).toBe(250)
    expect(db.tables.job_embedding_claims).toEqual([])
  })

  it('forgets batches from the log after a few days', async () => {
    const db = new FakeDb()
    db.tables.embedding_batches = [
      { name: 'batches/ancient', size: 5, created_at: hoursAgo(100) },
      { name: 'batches/recent', size: 5, created_at: hoursAgo(5) },
    ]
    await collectEmbeddingBatches(asDb(db))
    expect(db.tables.embedding_batches.map((b) => b.name)).toEqual(['batches/recent'])
  })
})
