import { describe, expect, it } from 'vitest'
import type { Recipe } from '../types'
import { collectBoards, crawlOffsetFor, CRAWL_ROTATION, BOARD_HOSTS, ENTERPRISE_BOARD_METHODS, MORE_BOARD_METHODS, domainFromJobUrls, domainsFromDescriptions, guessDomains, vendorWebsite, nameFromSlug, nameFromSnapshot, parseCdxLines, placeholderDomain, shardUrl, siteVouchesFor } from './boards'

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

  it('lists the smaller vendors too', () => {
    const boards = new Map<string, Recipe>()
    collectBoards(
      [
        'https://acme.bamboohr.com/careers/12',
        'https://www.bamboohr.com/careers',
        'https://jobs.jobvite.com/acme/job/oABC',
        'https://ats.rippling.com/acme-careers/jobs/761db634-57a7-4e6e-932d-e78705b3f4a5',
        'https://jobs.gem.com/-joinforage/am9icG9zdDoQ',
        'https://50sport.careers.hibob.com/jobs/4238aafc',
        'https://careers-acme.icims.com/jobs/1',
        'https://cdn01.icims.com/logo.png',
        'https://acme.applytojob.com/apply/1',
        'https://breezy.hr/',
        'https://acme.breezy.hr/p/abc',
      ],
      boards,
      MORE_BOARD_METHODS,
    )
    expect([...boards.keys()].sort()).toEqual(['bamboohr:acme', 'breezy:acme', 'gem:-joinforage', 'hibob:50sport', 'icims:careers-acme', 'jazzhr:acme', 'jobvite:acme', 'rippling:acme-careers'])
  })

  it('has a host to list for every vendor in the groups', () => {
    for (const method of [...MORE_BOARD_METHODS, ...ENTERPRISE_BOARD_METHODS]) expect(BOARD_HOSTS.some((h) => h.method === method)).toBe(true)
  })

  it('lists Workday and Oracle careers sites by host and site, skipping files and job paths', () => {
    const boards = new Map<string, Recipe>()
    collectBoards(
      [
        'https://reddyice.wd5.myworkdayjobs.com/ReddyIceExternal/job/Anniston/Driver_JR1/apply',
        'https://reddyice.wd5.myworkdayjobs.com/en-US/ReddyIceExternal',
        'https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs',
        'https://acme.wd1.myworkdayjobs.com/robots.txt',
        'https://viscofan.impl-wd103.myworkdayjobs.com/External',
        'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/123',
        'https://eeho.fa.us2.oraclecloud.com/favicon.ico',
      ],
      boards,
      ENTERPRISE_BOARD_METHODS,
    )
    expect([...boards.keys()].sort()).toEqual([
      'oracle:eeho.fa.us2.oraclecloud.com/cx_1',
      'workday:nvidia.wd5.myworkdayjobs.com/nvidiaexternalcareersite',
      'workday:reddyice.wd5.myworkdayjobs.com/reddyiceexternal',
    ])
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

  it('drops the careers part of a careers-site slug', () => {
    expect(nameFromSlug('careers-acme')).toBe('Acme')
    expect(nameFromSlug('acme-careers')).toBe('Acme')
    expect(nameFromSlug('jobs-acme-corp')).toBe('Acme Corp')
    // Nothing left of the name: keep what there is.
    expect(nameFromSlug('careers-ab')).toBe('Careers Ab')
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

describe('which crawl a daily run reads', () => {
  const day = 86_400_000
  it('rotates through the newest crawls, one a day', () => {
    const offsets = [0, 1, 2, 3, 4, 5].map((d) => crawlOffsetFor(d * day))
    expect(offsets.slice(0, CRAWL_ROTATION)).toEqual([0, 1, 2])
    expect(offsets.slice(CRAWL_ROTATION)).toEqual([0, 1, 2])
  })

  it('stays the same through one day', () => {
    expect(crawlOffsetFor(5 * day)).toBe(crawlOffsetFor(5 * day + day - 1))
  })
})
