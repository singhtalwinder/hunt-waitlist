import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../types'

// Reading a board and looking for its company's site both go to the network; here the board has jobs and no site.
const extract = vi.hoisted(() => ({ jobs: [] as unknown[], error: null as Error | null }))
vi.mock('../extract', () => ({
  runExtractor: async () => {
    if (extract.error) throw extract.error
    return { jobs: extract.jobs, snapshot: '{}', snapshotType: 'json', complete: true }
  },
}))
vi.mock('../http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../http')>()),
  fetchJson: async () => {
    throw new Error('offline')
  },
  fetchHtml: async () => {
    throw new Error('offline')
  },
}))
vi.mock('./sources', async (importOriginal) => ({ ...(await importOriginal<typeof import('./sources')>()), resolveDomain: async () => null }))
const saved = vi.hoisted(() => ({ detections: [] as unknown[] }))
vi.mock('../detect', () => ({
  saveDetection: async (_db: unknown, companyId: string, detection: unknown) => {
    saved.detections.push({ companyId, detection })
    return { changed: true }
  },
}))

import { ScrapeError } from '../errors'
import { NO_WEBSITE_REASON, activateBoard, assessBoard, placeholderDomain } from './boards'

const lever: Recipe = { method: 'lever', atsSlug: 'acme-corp', config: {} }

const job = (n: number) => ({
  externalId: String(n),
  url: `https://jobs.lever.co/acme-corp/${n}`,
  applyUrl: null,
  title: `Account Executive ${n}`,
  description: 'Join us.',
  department: 'Sales',
  location: 'New York, NY',
  workplace: 'onsite',
  employmentType: null,
  postedAt: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  countryCodes: ['US'],
})

beforeEach(() => {
  extract.jobs = [job(1), job(2), job(3), job(4)]
  extract.error = null
  saved.detections = []
})

describe('reading a board', () => {
  it('leaves a board that turned us away (403) for a later run instead of recording it as gone', async () => {
    extract.error = new ScrapeError('http_4xx', 'HTTP 403 from acme.wd5.myworkdayjobs.com', { status: 403 })
    expect(await assessBoard(lever)).toMatchObject({ kind: 'transient' })
    extract.error = new ScrapeError('http_4xx', 'HTTP 404 from api.lever.co', { status: 404 })
    expect(await assessBoard(lever)).toMatchObject({ kind: 'rejected' })
  })

  it('takes the domain the listing source gives, without looking for one', async () => {
    const a = await assessBoard(lever, { domain: 'acme.com' })
    expect(a).toMatchObject({ kind: 'ok', domain: 'acme.com', how: 'listing source', boardOnly: false })
  })
})

describe('a board whose company site cannot be found', () => {
  it('is turned down unless the caller tracks boards by themselves', async () => {
    const a = await assessBoard(lever)
    expect(a).toEqual({ kind: 'rejected', reason: NO_WEBSITE_REASON })
  })

  it('is tracked under its placeholder when it has open roles', async () => {
    const a = await assessBoard(lever, { allowBoardOnly: true })
    expect(a.kind).toBe('ok')
    if (a.kind !== 'ok') return
    expect(a.boardOnly).toBe(true)
    expect(a.domain).toBe(placeholderDomain(lever))
    expect(a.name).toBe('Acme Corp')
    expect(a.jobs).toBe(4)
  })

  it('is still turned down when nothing is open, since there is nothing else to go on', async () => {
    extract.jobs = []
    const a = await assessBoard(lever, { allowBoardOnly: true })
    expect(a.kind).toBe('rejected')
    // Distinct from the old reason, so it is not mistaken for a board waiting to be taken on.
    if (a.kind === 'rejected') expect(a.reason).not.toBe(NO_WEBSITE_REASON)
  })

  it('is turned down when none of its roles has a usable location, as for any board', async () => {
    extract.jobs = [{ ...job(1), location: null, countryCodes: [] }, { ...job(2), location: null, countryCodes: [] }]
    const a = await assessBoard(lever, { allowBoardOnly: true })
    expect(a).toMatchObject({ kind: 'rejected' })
  })
})

type Row = Record<string, unknown>
/** Just enough of the query builder for `activateBoard`: rows keyed by domain, with the writes it makes. */
function fakeDb(rows: Row[]) {
  const writes: { op: string; row: Row }[] = []
  const builder = (filters: Record<string, unknown> = {}, pending?: { op: string; row: Row }) => {
    const api: Record<string, unknown> = {
      select: () => api,
      eq: (col: string, value: unknown) => builder({ ...filters, [col]: value }, pending),
      maybeSingle: async () => ({ data: rows.find((r) => Object.entries(filters).every(([k, v]) => r[k] === v)) ?? null, error: null }),
      update: (row: Row) => {
        writes.push({ op: 'update', row })
        return builder(filters, { op: 'update', row })
      },
      upsert: (row: Row) => {
        writes.push({ op: 'upsert', row })
        return builder(filters, { op: 'upsert', row })
      },
      then: (resolve: (v: unknown) => void) => resolve({ data: pending?.op === 'upsert' ? [{ id: 'new-company' }] : null, error: null }),
    }
    return api
  }
  return { db: { from: () => builder() } as never, writes }
}

describe('activating a board with no company site', () => {
  it('creates an active company with no website, keyed by the board', async () => {
    const { db, writes } = fakeDb([])
    const r = await activateBoard(db, lever, { allowBoardOnly: true })
    expect(r.outcome).toBe('active')
    const created = writes.find((w) => w.op === 'upsert')!.row
    expect(created).toMatchObject({ domain: 'acme-corp.lever.invalid', name: 'Acme Corp', website: null, status: 'active', discovered_from: 'common_crawl' })
    // The evaluation queue's hourly cap counts this column, so board runs leave it alone.
    expect(created).not.toHaveProperty('evaluated_at')
    // A stamp for the monthly look for the site, so it isn't looked for again straight away.
    expect(created.links_scanned_at).toBeTruthy()
    expect(saved.detections).toHaveLength(1)
  })

  it('takes over the row an earlier run left as rejected', async () => {
    const { db, writes } = fakeDb([{ id: 'old', domain: 'acme-corp.lever.invalid', status: 'rejected', industry: null, company_sources: [] }])
    const r = await activateBoard(db, lever, { allowBoardOnly: true })
    expect(r.outcome).toBe('active')
    expect(writes.find((w) => w.op === 'update')!.row).toMatchObject({ name: 'Acme Corp', website: null, status: 'active' })
    expect(writes.some((w) => w.op === 'upsert')).toBe(false)
    expect(saved.detections).toEqual([expect.objectContaining({ companyId: 'old' })])
  })

  it('never overwrites a company already tracked by that board with a rejection', async () => {
    const { db, writes } = fakeDb([{ id: 'live', domain: 'acme-corp.lever.invalid', status: 'active', company_sources: [{ id: 's1' }] }])
    const r = await activateBoard(db, lever, { allowBoardOnly: true })
    expect(r.outcome).toBe('rejected')
    expect(writes).toEqual([])
  })
})
