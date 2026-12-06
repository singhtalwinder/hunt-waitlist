import { beforeEach, describe, expect, it, vi } from 'vitest'

// Network and pacing are faked: these tests are about reading each site's response and walking its pages.
const responses = new Map<string, unknown>()
const requested: string[] = []
const sentHeaders: Record<string, string>[] = []

vi.mock('../http', () => ({
  fetchJson: vi.fn(async (url: string, opts: { body?: unknown } = {}) => {
    const key = opts.body ? `${url} ${JSON.stringify(opts.body)}` : url
    requested.push(key)
    const hit = [...responses].find(([k]) => key.startsWith(k))
    if (!hit) throw new Error(`unexpected request ${key}`)
    const data = typeof hit[1] === 'function' ? (hit[1] as (u: string) => unknown)(key) : hit[1]
    return { data, raw: JSON.stringify(data).slice(0, 50) }
  }),
  httpFetch: vi.fn(async (url: string, opts: { headers?: Record<string, string> } = {}) => {
    requested.push(url)
    sentHeaders.push(opts.headers ?? {})
    const hit = [...responses].find(([k]) => url.startsWith(k))
    if (!hit) throw new Error(`unexpected request ${url}`)
    const data = typeof hit[1] === 'function' ? (hit[1] as (u: string) => unknown)(url) : hit[1]
    return { status: 200, url, body: JSON.stringify(data), contentType: 'application/json', setCookie: ['_vs=abc123; Path=/; Secure'] }
  }),
  fetchHtml: vi.fn(async (url: string) => {
    requested.push(url)
    const hit = [...responses].find(([k]) => url.startsWith(k))
    if (!hit) throw new Error(`unexpected request ${url}`)
    const body = typeof hit[1] === 'function' ? (hit[1] as (u: string) => string)(url) : (hit[1] as string)
    return { status: 200, url, body, contentType: 'text/html' }
  }),
}))
vi.mock('./polite', () => ({ pacedByHost: async (_host: string, _ms: number, fn: () => unknown) => fn() }))

import { validateJobs } from '../validate'
import { parseApplePage, fetchApple } from './apple'
import { fetchAmazon, parseAmazonPage, readFacet } from './amazon'
import { eightfoldConfigFrom, fetchEightfold, parseEightfoldPage } from './eightfold'
import { fetchGoogle, parseGoogleRows, readJobBlock } from './google'

beforeEach(() => {
  responses.clear()
  requested.length = 0
  sentHeaders.length = 0
  vi.useFakeTimers({ toFake: ['setTimeout'] })
})

const run = async <T>(p: Promise<T>): Promise<T> => {
  await vi.runAllTimersAsync()
  return p
}

describe('Eightfold', () => {
  const cfg = eightfoldConfigFrom({ host: 'jobs.example.com', domain: 'example.com' })
  const position = (id: number) => ({
    id,
    displayJobId: `JR${id}`,
    name: `Engineer ${id}`,
    locations: ['Israel, Yokneam', 'United States, CA, Santa Clara'],
    standardizedLocations: ["Yokne'am Illit, North District, IL", 'Santa Clara, CA, US'],
    postedTs: 1796515200,
    department: 'Engineering',
    workLocationOption: 'hybrid',
    positionUrl: `/careers/job/${id}`,
  })

  it('reads the title, both offices, country codes and work style', () => {
    const { jobs, total } = parseEightfoldPage(cfg, { data: { count: 2670, positions: [position(1)] } })
    const [job] = validateJobs(jobs).valid
    expect(total).toBe(2670)
    expect(job.url).toBe('https://jobs.example.com/careers/job/1')
    expect(job.externalId).toBe('JR1')
    expect(job.countryCodes.sort()).toEqual(['IL', 'US'])
    expect(job.workplace).toBe('hybrid')
    expect(job.postedAt).toBe('2026-12-06T00:00:00.000Z')
  })

  it('takes the domain from the source slug when the config has none', () => {
    expect(eightfoldConfigFrom({ host: 'jobs.example.com' }, 'Example.com')).toEqual({ host: 'jobs.example.com', domain: 'example.com' })
    expect(() => eightfoldConfigFrom({ host: 'not a host' }, 'example.com')).toThrow()
    expect(() => eightfoldConfigFrom({}, null)).toThrow()
  })

  it('walks every page and is complete only when it reached the site count', async () => {
    const all = Array.from({ length: 25 }, (_, i) => position(i + 1))
    responses.set('https://jobs.example.com/api/pcsx/search', (url: string) => {
      const start = Number(new URL(url).searchParams.get('start'))
      return { data: { count: 25, positions: all.slice(start, start + 10) } }
    })
    const res = await run(fetchEightfold(cfg))
    expect(res.jobs).toHaveLength(25)
    expect(res.complete).toBe(true)
    // Three pages of jobs, then the empty page that proves the list ended.
    expect(requested).toHaveLength(4)
  })

  it('keeps the session the site hands out and sends it back on the next calls', async () => {
    const position = { id: 1, displayJobId: 'JR1', name: 'Engineer', standardizedLocations: [], positionUrl: '/careers/job/1' }
    responses.set('https://cookies.example.com/api/pcsx/search', (url: string) => ({
      data: { count: 1, positions: new URL(url).searchParams.get('start') === '0' ? [position] : [] },
    }))
    await run(fetchEightfold(eightfoldConfigFrom({ host: 'cookies.example.com', domain: 'example.com' })))
    expect(sentHeaders[0].Cookie).toBeUndefined()
    expect(sentHeaders[1].Cookie).toBe('_vs=abc123')
  })

  it('is incomplete when the site stops short of its own count', async () => {
    responses.set('https://jobs.example.com/api/pcsx/search', (url: string) => {
      const start = Number(new URL(url).searchParams.get('start'))
      return { data: { count: 50, positions: start === 0 ? Array.from({ length: 10 }, (_, i) => position(i + 1)) : [] } }
    })
    const res = await run(fetchEightfold(cfg))
    expect(res.jobs).toHaveLength(10)
    expect(res.complete).toBe(false)
  })
})

describe('Apple', () => {
  const row = (id: string, country = 'iso-country-DEU') => ({
    positionId: id,
    postingTitle: `Specialist ${id}`,
    transformedPostingTitle: `specialist-${id}`,
    postDateInGMT: '2026-12-06T10:15:35.923053699Z',
    team: { teamName: 'Apple Retail' },
    homeOffice: false,
    locations: [{ city: 'Berlin', stateProvince: '', countryName: 'Germany', countryID: country, name: 'Berlin' }],
  })

  it('reads the posting, its team and the country from the iso-country id', () => {
    const { jobs, total } = parseApplePage({ res: { totalRecords: 6615, searchResults: [row('114438029')] } })
    const [job] = validateJobs(jobs).valid
    expect(total).toBe(6615)
    expect(job.url).toBe('https://jobs.apple.com/en-us/details/114438029/specialist-114438029')
    expect(job.department).toBe('Apple Retail')
    expect(job.location).toBe('Berlin, Germany')
    expect(job.countryCodes).toEqual(['DE'])
  })

  it('drops a country it cannot name instead of guessing', () => {
    const [job] = validateJobs(parseApplePage({ res: { searchResults: [row('1', 'iso-country-ZZZ')] } }).jobs).valid
    expect(job.countryCodes).toEqual([])
  })

  it('treats an empty first page as a failure, not as "no jobs"', async () => {
    responses.set('https://jobs.apple.com/api/v1/search', { res: { totalRecords: 0, searchResults: [] } })
    await expect(fetchApple()).rejects.toThrow(/no postings/)
  })

  it('pages to the end of the list and merges the rows of a posting open in several places', async () => {
    const all = [...Array.from({ length: 24 }, (_, i) => row(String(1000 + i))), row('1000', 'iso-country-FRA')]
    responses.set('https://jobs.apple.com/api/v1/search', (key: string) => {
      const page = JSON.parse(key.slice(key.indexOf(' ') + 1)).page as number
      return { res: { totalRecords: 25, searchResults: all.slice((page - 1) * 20, page * 20) } }
    })
    const res = await run(fetchApple())
    // 25 rows, 24 postings: the count of rows is not the count of jobs, so completeness is the end of the list.
    expect(res.jobs).toHaveLength(24)
    expect(res.complete).toBe(true)
    const merged = validateJobs(res.jobs).valid.find((j) => j.externalId === '1000')!
    expect(merged.countryCodes.sort()).toEqual(['DE', 'FR'])
  })
})

describe('Google', () => {
  const place = (text: string, country: string) => [text, [text], text.split(',')[0], null, null, country]
  const jobRow = (id: string, title: string, company: string, places = [place('Sunnyvale, CA, USA', 'US')]) => {
    const row: unknown[] = new Array(21).fill(null)
    row[0] = id
    row[1] = title
    row[3] = [null, '<ul><li>Lead the roadmap</li></ul>']
    row[4] = [null, '<h3>Minimum qualifications:</h3><ul><li>BS degree</li></ul>']
    row[7] = company
    row[9] = places
    row[10] = [null, '<p>About the team</p>']
    row[12] = [1796393234, 16000000]
    return row
  }
  const pageHtml = (rows: unknown[], total: number) =>
    `<html><script>AF_initDataCallback({key: 'ds:0', hash: '1', data:[[["x","Google","google"]]], sideChannel: {}});</script>` +
    `<script>AF_initDataCallback({key: 'ds:1', hash: '2', data:${JSON.stringify([rows, null, total, 20])}, sideChannel: {}});</script></html>`

  it('finds the job block among the page data and ignores the others', () => {
    const block = readJobBlock(pageHtml([jobRow('111', 'Software Engineer', 'Google')], 2853))
    expect(block?.total).toBe(2853)
    expect(block?.rows).toHaveLength(1)
    expect(readJobBlock('<html>nothing</html>')).toBeNull()
  })

  it('reads the full posting, its places and country codes', () => {
    const [{ job, company }] = parseGoogleRows([jobRow('111', 'Software Engineer, AI/ML', 'YouTube', [place('Sunnyvale, CA, USA', 'US'), place('Dublin, Ireland', 'IE')])])
    const [valid] = validateJobs([job]).valid
    expect(company).toBe('YouTube')
    expect(valid.url).toBe('https://www.google.com/about/careers/applications/jobs/results/111-software-engineer-ai-ml')
    expect(valid.location).toBe('Sunnyvale, CA, USA; Dublin, Ireland')
    expect(valid.countryCodes.sort()).toEqual(['IE', 'US'])
    expect(valid.description).toContain('About the team')
    expect(valid.description).toContain('Minimum qualifications')
    expect(valid.description).toContain('Responsibilities')
  })

  it('keeps only the named brands but judges completeness on the whole list', async () => {
    responses.set('https://www.google.com/about/careers/applications/jobs/results/', (url: string) => {
      const page = Number(new URL(url).searchParams.get('page'))
      if (page === 1) return pageHtml([jobRow('1', 'A', 'Google'), jobRow('2', 'B', 'DeepMind')], 3)
      if (page === 2) return pageHtml([jobRow('3', 'C', 'Waymo')], 3)
      return '<html></html>'
    })
    const res = await run(fetchGoogle({ companies: ['Google', 'YouTube'] }))
    expect(res.jobs.map((j) => j.title)).toEqual(['A'])
    expect(res.complete).toBe(true)
    const deepmind = await run(fetchGoogle({ companies: ['deepmind'] }))
    expect(deepmind.jobs.map((j) => j.title)).toEqual(['B'])
  })

  it('fails loudly when the first page has no job data', async () => {
    responses.set('https://www.google.com/about/careers/applications/jobs/results/', '<html>blocked</html>')
    await expect(fetchGoogle()).rejects.toThrow(/no job data/)
  })
})

describe('Amazon', () => {
  it('reads facets given as single-entry objects', () => {
    expect(readFacet({ normalized_country_code_facet: [{ USA: 12478 }, { IND: 2005 }] }, 'normalized_country_code')).toEqual([
      { value: 'USA', count: 12478 },
      { value: 'IND', count: 2005 },
    ])
    expect(readFacet({}, 'category')).toEqual([])
  })

  const job = (id: number, extra: Record<string, unknown> = {}) => ({
    id_icims: String(id),
    title: `Engineer ${id}`,
    job_path: `/en/jobs/${id}/engineer-${id}`,
    job_category: 'Software Development',
    job_schedule_type: 'full-time',
    posted_date: 'December  4, 2026',
    description: 'Build <b>things</b>',
    basic_qualifications: '- BS',
    preferred_qualifications: '- MS',
    locations: [JSON.stringify({ normalizedLocation: 'London, England, GBR', countryIso2a: 'GB' })],
    ...extra,
  })

  it('reads the posting, its qualifications, location, country and the padded date', () => {
    const { jobs, hits } = parseAmazonPage({ hits: 718, jobs: [job(1)] })
    const [valid] = validateJobs(jobs).valid
    expect(hits).toBe(718)
    expect(valid.url).toBe('https://www.amazon.jobs/en/jobs/1/engineer-1')
    expect(valid.location).toBe('London, England, GBR')
    expect(valid.countryCodes).toEqual(['GB'])
    expect(valid.postedAt).toBe(new Date('December 4, 2026').toISOString())
    expect(valid.description).toContain('Basic qualifications')
    expect(valid.description).toContain('Preferred qualifications')
  })

  it('reads a country over the 10,000 cap one business category at a time', async () => {
    const big = Array.from({ length: 150 }, (_, i) => job(1000 + i))
    const small = Array.from({ length: 30 }, (_, i) => job(5000 + i))
    responses.set('https://www.amazon.jobs/en/search.json', (key: string) => {
      const p = new URL(key).searchParams
      const country = p.get('normalized_country_code[]')
      const category = p.get('business_category[]')
      const offset = Number(p.get('offset'))
      const facets = {
        normalized_country_code_facet: [{ USA: 10_150 }, { GBR: 30 }],
        business_category_facet: [{ aws: 150 }, { 'fulfillment-and-operations': 10_000 }],
      }
      if (!country) return { hits: 10_000, jobs: [], facets }
      if (country === 'GBR') return { hits: 30, jobs: small.slice(offset, offset + 100), facets }
      if (!category) return { hits: 10_000, jobs: [], facets }
      const pool = category === 'aws' ? big : Array.from({ length: 10_000 }, (_, i) => job(20_000 + i))
      return { hits: pool.length, jobs: pool.slice(offset, offset + 100), facets }
    })
    const res = await run(fetchAmazon())
    expect(res.jobs).toHaveLength(150 + 10_000 + 30)
    expect(res.complete).toBe(true)
    expect(requested.some((r) => r.includes('business_category%5B%5D=aws'))).toBe(true)
  }, 30_000)

  it('is incomplete when a slice comes back short of its own count', async () => {
    responses.set('https://www.amazon.jobs/en/search.json', (key: string) => {
      const country = new URL(key).searchParams.get('normalized_country_code[]')
      const facets = { normalized_country_code_facet: [{ GBR: 30 }] }
      return country ? { hits: 30, jobs: [job(1), job(2)], facets } : { hits: 30, jobs: [], facets }
    })
    const res = await run(fetchAmazon())
    expect(res.jobs).toHaveLength(2)
    expect(res.complete).toBe(false)
  })
})
