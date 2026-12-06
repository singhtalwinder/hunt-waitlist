import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CareersSurface } from './discovery/careers'

// A homepage plain HTTP could not open: the careers search finds nothing, so the browser is the only way in.
const surface = (): CareersSurface => ({ origin: 'https://bigco.com', home: null, fetched: [], pages: [], sitemap: null, jobPathHint: null, notes: ['homepage unreachable'] })

const render = vi.fn()
const runExtractor = vi.fn()

vi.mock('./discovery/careers', async (orig) => ({
  ...(await orig<typeof import('./discovery/careers')>()),
  discoverCareersSurface: vi.fn(async () => surface()),
  expandWithSitemap: vi.fn(async () => undefined),
  tryFetch: vi.fn(async () => null),
}))
vi.mock('./browser', () => ({ renderPage: (...args: unknown[]) => render(...args) }))
vi.mock('./extract', () => ({ runExtractor: (...args: unknown[]) => runExtractor(...args) }))
vi.mock('@/lib/ai/models', async (orig) => ({ ...(await orig<typeof import('@/lib/ai/models')>()), aiConfigured: () => false }))

import { detectSource } from './detect'

const job = (n: number) => ({ externalId: String(n), url: `https://boards.greenhouse.io/bigco/jobs/${n}`, applyUrl: null, title: `Engineer ${n}`, description: null, department: null, location: 'Austin, TX', workplace: 'unknown', employmentType: null, postedAt: null, salaryMin: null, salaryMax: null, salaryCurrency: null, countryCodes: ['US'] })

beforeEach(() => {
  render.mockReset()
  runExtractor.mockReset()
})

describe('a homepage plain HTTP could not open', () => {
  it('is opened in the browser, and a job board linked from it is used', async () => {
    render.mockResolvedValue({ html: '<a href="https://boards.greenhouse.io/bigco">Careers</a>', finalUrl: 'https://bigco.com/', frameUrls: [], status: 200, truncated: false })
    runExtractor.mockResolvedValue({ jobs: [job(1), job(2), job(3)], snapshot: '', snapshotType: 'json', complete: true })
    const report = await detectSource({ name: 'BigCo', domain: 'bigco.com' }, { allowBrowser: true, allowSlugProbe: false })
    expect(render).toHaveBeenCalledWith('https://bigco.com')
    expect(report.detection?.recipe).toMatchObject({ method: 'greenhouse', atsSlug: 'bigco' })
    // The rendered homepage is the first page, so the verdict is about the company's careers, not "site unreachable".
    expect(report.pages[0]).toMatchObject({ url: 'https://bigco.com/' })
  })

  it('follows a careers link on the rendered homepage when it names no board', async () => {
    render
      .mockResolvedValueOnce({ html: '<a href="/careers">Careers</a>', finalUrl: 'https://bigco.com/', frameUrls: [], status: 200, truncated: false })
      .mockResolvedValueOnce({ html: '<p>Join us</p>', finalUrl: 'https://bigco.com/careers', frameUrls: [], status: 200, truncated: false })
    const report = await detectSource({ name: 'BigCo', domain: 'bigco.com' }, { allowBrowser: true, allowSlugProbe: false })
    expect(render.mock.calls.map((c) => c[0])).toEqual(['https://bigco.com', 'https://bigco.com/careers'])
    expect(report.attempts.join('\n')).toContain('browser homepage links to https://bigco.com/careers')
  })

  it('stays unopened without the browser, and says nothing was read', async () => {
    const report = await detectSource({ name: 'BigCo', domain: 'bigco.com' }, { allowBrowser: false, allowSlugProbe: false })
    expect(render).not.toHaveBeenCalled()
    expect(report.pages).toHaveLength(0)
    expect(report.detection).toBeNull()
  })

  it('records a browser that fails and carries on', async () => {
    render.mockRejectedValue(new Error('net::ERR_BLOCKED_BY_CLIENT'))
    const report = await detectSource({ name: 'BigCo', domain: 'bigco.com' }, { allowBrowser: true, allowSlugProbe: false })
    expect(report.detection).toBeNull()
    expect(report.attempts.join('\n')).toContain('browser homepage failed: net::ERR_BLOCKED_BY_CLIENT')
  })
})
