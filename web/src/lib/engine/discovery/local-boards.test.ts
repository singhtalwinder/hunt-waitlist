import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ScrapeError } from '../errors'
import { parseSitemap } from './sitemaps'

const fetchWantedlyCompanyPage = vi.fn()
vi.mock('../ats/wantedly', () => ({ fetchWantedlyCompanyPage: (...a: unknown[]) => fetchWantedlyCompanyPage(...a) }))
vi.mock('../ssrf', () => ({ assertPublicUrl: async () => undefined }))
const robotsFor = vi.fn<(url: string) => Promise<boolean>>(async () => true)
vi.mock('../ats/polite', () => ({
  assertRobotsAllows: async () => undefined,
  isRobotsAllowed: (url: string) => robotsFor(url),
  pacedByHost: async (_host: string, _ms: number, fn: () => Promise<unknown>) => fn(),
  LOCAL_BOARD_MIN_INTERVAL_MS: 0,
}))

import {
  collectGreenBoards,
  collectWantedlyBoards,
  greenCompaniesFromJobsSitemap,
  ownDomain,
  toCandidateInput,
  wantedlyCandidates,
  wantedlySlugsFromSitemap,
} from './local-boards'

const fixture = (name: string) => readFileSync(join(__dirname, '..', '__fixtures__', name), 'utf8')

describe('sitemap parsers (real sitemap excerpts)', () => {
  it('wantedly: only companies with an open-job category page are open, a bare /projects page is not enough', () => {
    const xml = fixture('wantedly-sitemap.xml')
    const all = wantedlySlugsFromSitemap(xml, false)
    const open = wantedlySlugsFromSitemap(xml)
    expect(all.length).toBeGreaterThan(0)
    expect(open.length).toBeGreaterThan(0)
    expect(open.every((s) => all.includes(s))).toBe(true)
    // Slugs only: members/about/stories/users pages never turn into companies.
    expect(all.every((s) => /^[A-Za-z0-9_-]+$/.test(s))).toBe(true)
  })

  it('wantedly: classifies hand-built entries', () => {
    const urls = [
      'https://www.wantedly.com/companies/open-co/projects',
      'https://www.wantedly.com/companies/open-co/projects/mid_career',
      'https://www.wantedly.com/companies/empty-co/projects',
      'https://www.wantedly.com/companies/empty-co/members',
      'https://www.wantedly.com/users/12',
      'https://www.wantedly.com/companies/other-co/projects/unknown_kind',
    ]
    const xml = `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`
    expect(wantedlySlugsFromSitemap(xml)).toEqual(['open-co'])
    expect(wantedlySlugsFromSitemap(xml, false).sort()).toEqual(['empty-co', 'open-co', 'other-co'])
  })

  it('real index and company sitemaps parse as expected', () => {
    const index = parseSitemap(fixture('wantedly-sitemap-index.xml'))
    expect(index.children).toEqual([1, 2, 3].map((n) => `https://www.wantedly.com/sitemaps/sitemap${n}.xml.gz`))
    const companies = parseSitemap(fixture('green-sitemap-companies.xml')).urls
    expect(companies).toHaveLength(12)
    expect(companies.every((u) => /^https:\/\/www\.green-japan\.com\/company\/\d+$/.test(u))).toBe(true)
  })

  it('green: counts open jobs per company id from the job sitemap', () => {
    const xml = `<urlset>${[
      'https://www.green-japan.com/company/467/job/2413',
      'https://www.green-japan.com/company/467/job/2414',
      'https://www.green-japan.com/company/420/job/3086',
      'https://www.green-japan.com/company/32',
      'https://www.green-japan.com/jobs/job_feature/8',
    ].map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`
    expect(greenCompaniesFromJobsSitemap(xml)).toEqual([
      { id: '467', jobs: 2 },
      { id: '420', jobs: 1 },
    ])
  })
})

describe('ownDomain', () => {
  it('keeps the company site and drops social profiles, link hubs and the board itself', () => {
    expect(ownDomain('https://wantedlyinc.com')).toBe('wantedlyinc.com')
    expect(ownDomain('www.acme.co.jp/about')).toBe('acme.co.jp')
    expect(ownDomain('https://www.facebook.com/acme')).toBeNull()
    expect(ownDomain('https://linktr.ee/acme')).toBeNull()
    expect(ownDomain('https://www.wantedly.com/companies/acme')).toBeNull()
    expect(ownDomain('not a url')).toBeNull()
    expect(ownDomain(null)).toBeNull()
  })
})

describe('collecting board recipes', () => {
  const realFetch = globalThis.fetch
  const files = ['https://www.wantedly.com/sitemaps/sitemap1.xml.gz', 'https://www.wantedly.com/sitemaps/sitemap2.xml.gz']
  const shard = (slugs: string[]) =>
    `<urlset>${slugs.map((s) => `<url><loc>https://www.wantedly.com/companies/${s}/projects/mid_career</loc></url>`).join('')}</urlset>`

  beforeEach(() => {
    robotsFor.mockClear()
    robotsFor.mockImplementation(async () => true)
    const bodies: Record<string, string> = {
      'https://www.wantedly.com/sitemaps/sitemap.xml.gz': `<sitemapindex>${files.map((f) => `<sitemap><loc>${f}</loc></sitemap>`).join('')}</sitemapindex>`,
      [files[0]]: shard(['a1', 'a2', 'a3']),
      [files[1]]: shard(['b1']),
      'https://www.green-japan.com/sitemap/jobs.xml': `<urlset>${[10, 11, 12, 13, 14].map((id) => `<url><loc>https://www.green-japan.com/company/${id}/job/${id}1</loc></url>`).join('')}<url><loc>https://www.green-japan.com/company/13/job/132</loc></url></urlset>`,
    }
    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const body = bodies[String(url)]
      if (body === undefined) return new Response('', { status: 404 })
      return new Response(String(url).endsWith('.gz') ? gzipSync(body) : body, { status: 200 })
    }) as typeof fetch
  })
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  it('wantedly: pages through shards with a cursor, keyed by boardKey, and stops at the end', async () => {
    const first = await collectWantedlyBoards({ limit: 2 })
    expect([...first.boards.keys()]).toEqual(['wantedly:a1', 'wantedly:a2'])
    expect([...first.boards.values()][0]).toEqual({ method: 'wantedly', atsSlug: 'a1', config: {} })
    expect(first.next).toEqual({ shard: 0, offset: 2 })

    const second = await collectWantedlyBoards({ limit: 2, cursor: first.next! })
    expect([...second.boards.keys()]).toEqual(['wantedly:a3'])
    expect(second.next).toEqual({ shard: 1, offset: 0 })

    const third = await collectWantedlyBoards({ limit: 2, cursor: second.next! })
    expect([...third.boards.keys()]).toEqual(['wantedly:b1'])
    expect(third.next).toBeNull()
  })

  it('green: caps the page, filters by job count and skips robots-disallowed company ids', async () => {
    robotsFor.mockImplementation(async (url: string) => !url.endsWith('/company/11'))
    const page = await collectGreenBoards({ limit: 2 })
    expect([...page.boards.keys()]).toEqual(['green:10', 'green:12'])
    expect([...page.boards.values()][0]).toEqual({ method: 'green', atsSlug: '10', config: {} })
    expect(page.next).toEqual({ offset: 3 })

    const rest = await collectGreenBoards({ limit: 10, cursor: page.next! })
    expect([...rest.boards.keys()]).toEqual(['green:13', 'green:14'])
    expect(rest.next).toBeNull()

    const multi = await collectGreenBoards({ minJobs: 2 })
    expect([...multi.boards.keys()]).toEqual(['green:13'])
    const small = await collectGreenBoards({ maxJobs: 1 })
    expect([...small.boards.keys()]).not.toContain('green:13')
  })
})

describe('wantedlyCandidates', () => {
  beforeEach(() => {
    fetchWantedlyCompanyPage.mockReset()
  })

  const company = (over: Record<string, unknown> = {}) => ({
    company: { slug: 'acme', name: 'Acme KK', website: 'https://www.acme.co.jp/', country: 'japan', shortLocation: '東京都', projectCount: 2, ...over },
    jobs: [{}, {}],
    complete: true,
  })

  it('returns candidates with the company domain and a wantedly hint, skipping empty and missing companies', async () => {
    fetchWantedlyCompanyPage
      .mockResolvedValueOnce(company())
      .mockResolvedValueOnce({ ...company({ slug: 'empty' }), jobs: [] })
      .mockRejectedValueOnce(new ScrapeError('config', 'not found', { status: 404 }))
      .mockResolvedValueOnce(company({ slug: 'nosite', name: 'No Site', website: 'https://www.facebook.com/nosite' }))
    const log = vi.fn()
    const out = await wantedlyCandidates(['acme', 'empty', 'gone', 'nosite'], { log })
    expect(out).toEqual([
      { board: 'wantedly', name: 'Acme KK', domain: 'acme.co.jp', website: 'https://acme.co.jp', hint: { method: 'wantedly', atsSlug: 'acme', config: {} }, region: 'other', jobs: 2 },
      { board: 'wantedly', name: 'No Site', domain: null, hint: { method: 'wantedly', atsSlug: 'nosite', config: {} }, region: 'other', jobs: 2 },
    ])
    expect(log).toHaveBeenCalledWith(expect.stringContaining('gone'))
  })

  it('stops the run when the board starts blocking us', async () => {
    fetchWantedlyCompanyPage.mockRejectedValue(new ScrapeError('blocked', 'HTTP 429', { status: 429 }))
    await expect(wantedlyCandidates(['a', 'b'])).rejects.toMatchObject({ errorClass: 'blocked' })
    expect(fetchWantedlyCompanyPage).toHaveBeenCalledTimes(1)
  })

  it('toCandidateInput needs a domain', async () => {
    fetchWantedlyCompanyPage.mockResolvedValueOnce(company()).mockResolvedValueOnce(company({ website: null }))
    const [withDomain, without] = await wantedlyCandidates(['acme', 'x'])
    expect(toCandidateInput(withDomain, 'manual')).toEqual({
      domain: 'acme.co.jp',
      name: 'Acme KK',
      website: 'https://acme.co.jp',
      hint: { method: 'wantedly', atsSlug: 'acme', config: {} },
      region: 'other',
      from: 'manual',
    })
    expect(toCandidateInput(without, 'manual')).toBeNull()
  })
})
