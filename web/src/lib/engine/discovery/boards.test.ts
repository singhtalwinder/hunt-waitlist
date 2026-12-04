import { describe, expect, it } from 'vitest'
import type { Recipe } from '../types'
import { collectBoards, domainFromJobUrls, domainsFromDescriptions, guessDomains, vendorWebsite, nameFromSlug, nameFromSnapshot, parseCdxLines, placeholderDomain, shardUrl, siteVouchesFor } from './boards'

const board = (method: Recipe['method'], atsSlug: string): Recipe => ({ method, atsSlug, config: {} })

describe('Common Crawl board listing', () => {
  it('reads the url of each index line and skips a truncated one', () => {
    const body = ['{"url": "https://jobs.lever.co/acme"}', '{"url": "https://jobs.lever.co/beta/123"}', '{"url": "https://jobs.lev'].join('\n')
    expect(parseCdxLines(body)).toEqual(['https://jobs.lever.co/acme', 'https://jobs.lever.co/beta/123'])
  })

  it('turns job URLs into one board per company', () => {
    const boards = new Map<string, Recipe>()
    collectBoards(
      [
        'https://job-boards.greenhouse.io/stripe/jobs/4020197002',
        'https://boards.greenhouse.io/stripe',
        'https://boards.greenhouse.io/embed/job_board?for=airbnb',
        'https://jobs.lever.co/Acme/0b1c2d3e/apply',
        'https://jobs.ashbyhq.com/cursor',
        'https://acme.jobs.personio.de/job/1',
        'https://foodora.teamtailor.com/jobs/1',
        'https://channable.recruitee.com/o/role',
        'https://jobs.smartrecruiters.com/Ubisoft2/123',
        'https://cazoo.pinpointhq.com/en/postings/1',
        'https://apply.workable.com/zeta/j/ABC123/',
        'https://apply.workable.com/j/ABC123',
        'https://jobs.lever.co/robots.txt',
        'https://job-boards.greenhouse.io/',
        'https://example.com/careers',
      ],
      boards,
    )
    const keys = [...boards.keys()].sort()
    expect(keys).toEqual([
      'ashby:cursor',
      'greenhouse:airbnb',
      'greenhouse:stripe',
      'lever:acme',
      'personio:acme',
      'pinpoint:cazoo',
      'recruitee:channable',
      'smartrecruiters:ubisoft2',
      'teamtailor:foodora',
      'workable:zeta',
    ])
  })

  it('keeps only the vendors it was asked for', () => {
    const boards = new Map<string, Recipe>()
    collectBoards(['https://jobs.lever.co/acme', 'https://jobs.ashbyhq.com/cursor'], boards, ['ashby'])
    expect([...boards.keys()]).toEqual(['ashby:cursor'])
  })

  it('ignores slugs that cannot be a board', () => {
    const boards = new Map<string, Recipe>()
    collectBoards(['https://jobs.lever.co/a', 'https://jobs.lever.co/-bad', `https://jobs.lever.co/${'x'.repeat(80)}`], boards)
    expect(boards.size).toBe(0)
  })
})

describe('naming a board', () => {
  it('builds a placeholder that can never collide with a real site', () => {
    expect(placeholderDomain(board('lever', 'Acme_Corp'))).toBe('acme-corp.lever.invalid')
    expect(placeholderDomain(board('greenhouse', 'acme'))).not.toBe(placeholderDomain(board('lever', 'acme')))
  })

  it('makes a readable name from a slug', () => {
    expect(nameFromSlug('acme-corp')).toBe('Acme Corp')
    expect(nameFromSlug('acme_labs')).toBe('Acme Labs')
    expect(nameFromSlug('cursor')).toBe('Cursor')
  })

  it('reads the company name already in a Workable widget payload', () => {
    expect(nameFromSnapshot('{"name":"Hugging Face","jobs":[]}')).toBe('Hugging Face')
    expect(nameFromSnapshot('{"jobs":[]}')).toBeNull()
    expect(nameFromSnapshot('<html>')).toBeNull()
  })
})

describe('finding the company website', () => {
  it('takes the domain the jobs link to, ignoring the vendor itself', () => {
    const jobs = [
      { url: 'https://stripe.com/jobs/search?gh_jid=1', applyUrl: null },
      { url: 'https://stripe.com/jobs/search?gh_jid=2', applyUrl: null },
      { url: 'https://job-boards.greenhouse.io/stripe/jobs/3', applyUrl: null },
    ]
    expect(domainFromJobUrls(jobs)).toBe('stripe.com')
  })

  it('finds nothing when every job lives on the vendor', () => {
    const jobs = [
      { url: 'https://jobs.lever.co/acme/1', applyUrl: 'https://jobs.lever.co/acme/1/apply' },
      { url: 'https://jobs.lever.co/acme/2', applyUrl: null },
    ]
    expect(domainFromJobUrls(jobs)).toBeNull()
  })

  it('does not take a social or hosting site for the company', () => {
    const jobs = [
      { url: 'https://www.linkedin.com/jobs/view/1', applyUrl: null },
      { url: 'https://acme.vercel.app/careers', applyUrl: null },
    ]
    expect(domainFromJobUrls(jobs)).toBeNull()
  })

  describe('a website the vendor holds', () => {
    it('only asks Ashby, and never for another vendor or a board with no slug', async () => {
      expect(await vendorWebsite({ method: 'lever', atsSlug: 'acme', config: {} })).toBeNull()
      expect(await vendorWebsite({ method: 'greenhouse', atsSlug: 'acme', config: {} })).toBeNull()
      expect(await vendorWebsite({ method: 'ashby', config: {} })).toBeNull()
    })
  })

  describe('domains named in job descriptions', () => {
    const d = (description: string | null) => ({ description })

    it('finds a company site whatever its country suffix', () => {
      const jobs = [
        d('<p>Join us. More about us at <a href="https://www.harbourlight.com.hk/about">our site</a>.</p>'),
        d('We are a Hong Kong team. Visit www.harbourlight.com.hk for more.'),
      ]
      expect(domainsFromDescriptions(jobs)).toEqual(['harbourlight.com.hk'])
    })

    it('ignores vendor, social and noise links, and one-off mentions when there are several jobs', () => {
      const jobs = [
        d('Apply at https://jobs.lever.co/acme/1 or follow https://www.linkedin.com/company/acme and https://other-partner.com'),
        d('Powered by https://jobs.lever.co/acme/2, see https://twitter.com/acme'),
      ]
      expect(domainsFromDescriptions(jobs)).toEqual([])
    })

    it('trusts a single job with a single mention, and ranks by how many jobs mention a site', () => {
      expect(domainsFromDescriptions([d('See www.solo-studio.jp')])).toEqual(['solo-studio.jp'])
      const jobs = [d('www.alpha.com and www.beta.com'), d('www.alpha.com'), d('www.alpha.com and www.beta.com'), d(null)]
      expect(domainsFromDescriptions(jobs)).toEqual(['alpha.com', 'beta.com'])
    })

    it('copes with jobs that have no description', () => {
      expect(domainsFromDescriptions([d(null), d('')])).toEqual([])
      expect(domainsFromDescriptions([])).toEqual([])
    })
  })

  it('guesses likely domains from a slug', () => {
    const guesses = guessDomains('acme-corp')
    expect(guesses).toContain('acmecorp.com')
    expect(guesses).toContain('acme-corp.io')
    expect(guessDomains('ab')).toEqual([])
    expect(guessDomains('acme', 'personio')).toContain('acme.de')
    expect(guessDomains('acme', 'teamtailor')).toContain('acme.se')
  })

  it('splits an oversized crawl by slug path or by subdomain', () => {
    expect(shardUrl('jobs.lever.co/*', 'a')).toBe('jobs.lever.co/a')
    expect(shardUrl('*.jobs.personio.de/*', 's', 'host')).toBe('s*.jobs.personio.de/*')
  })

  it('tries a slug that is already a domain first', () => {
    expect(guessDomains('nomic.ai')[0]).toBe('nomic.ai')
  })

  describe('a guessed site', () => {
    const recipe = board('lever', 'mercury')
    it('is accepted when it links to the same board', () => {
      const html = '<html><title>Home</title><a href="https://jobs.lever.co/mercury">Careers</a></html>'
      expect(siteVouchesFor(html, 'https://mercury.com/', recipe, ['Mercury'])).toBe(true)
    })

    it('is accepted when its title names the company', () => {
      expect(siteVouchesFor('<title>Mercury | Banking for startups</title>', 'https://mercury.com/', recipe, ['Mercury'])).toBe(true)
    })

    it('is rejected when it links to a different board', () => {
      const html = '<title>Other</title><a href="https://jobs.lever.co/someone-else">Careers</a>'
      expect(siteVouchesFor(html, 'https://mercury.io/', recipe, ['Mercury'])).toBe(false)
    })

    it('is rejected when it is some unrelated site', () => {
      expect(siteVouchesFor('<title>Domain for sale</title>', 'https://mercury.co/', recipe, ['Mercury'])).toBe(false)
    })
  })
})
