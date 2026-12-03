import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { extractOutboundDomains } from '../extract/html'
import { sitemapConfigFrom } from '../extract/sitemap'
import { diagnoseNoSource, unsupportedAts } from './diagnose'
import { candidatePriority, dedupeByLabel, domainLabel, pickHubLinks } from './links'
import { crawlSitemaps, parseSitemap, sitemapsFromRobots } from './sitemaps'
import { boardKey, parseA16zPortfolio, parseHnPost, parseRemoteInTech, recipeFromUrl, simplifyCandidates } from './sources'
import { dominantJobPrefix, isJobDetailUrl, listingScore } from './urls'

describe('listing page detection', () => {
  it('recognises careers landing and job-list pages', () => {
    for (const path of ['/careers', '/jobs', '/company/careers', '/about/careers', '/careers/open-positions', '/en/careers', '/join-us', '/work-with-us', '/careers/jobs']) {
      expect(listingScore(`https://acme.com${path}`), path).toBeGreaterThan(0)
    }
  })

  it('rejects job pages, blog posts and unrelated pages', () => {
    for (const path of ['/careers/senior-engineer-4821', '/blog/careers-in-ai', '/about', '/pricing', '/jobs/12345', '/careers/team/engineering', '/careers.pdf', '/a/b/c/careers']) {
      expect(listingScore(`https://acme.com${path}`), path).toBe(0)
    }
  })

  it('ranks the shallow canonical page above deeper variants', () => {
    expect(listingScore('https://acme.com/careers')).toBeGreaterThan(listingScore('https://acme.com/company/careers'))
    expect(listingScore('https://acme.com/careers')).toBeGreaterThan(listingScore('https://acme.com/careers/open-positions') - 10)
  })
})

describe('job detail detection', () => {
  it('accepts posting slugs and numeric ids', () => {
    for (const path of ['/careers/senior-backend-engineer', '/jobs/12345', '/careers/positions/staff-designer-remote', '/en/jobs/data-scientist-4821', '/careers/job/9f3a2b1c']) {
      expect(isJobDetailUrl(`https://acme.com${path}`), path).toBe(true)
    }
  })

  it('rejects department pages, list pages, and non-careers sections', () => {
    for (const path of ['/careers', '/careers/engineering', '/careers/open-positions', '/jobs/search', '/blog/jobs/how-to-hire', '/careers/teams/platform-engineering', '/jobs/page/2', '/careers/logo.png', '/careers/benefits.pdf']) {
      expect(isJobDetailUrl(`https://acme.com${path}`), path).toBe(false)
    }
  })

  it('finds the dominant section only when one prefix clearly wins', () => {
    const urls = Array.from({ length: 10 }, (_, i) => `https://acme.com/careers/positions/role-${i}-engineer`)
    expect(dominantJobPrefix(urls)).toEqual({ prefix: '/careers/positions', count: 10 })
    const mixed = [...urls.slice(0, 5), ...Array.from({ length: 5 }, (_, i) => `https://acme.com/de/jobs/stelle-${i}-entwickler`)]
    expect(dominantJobPrefix(mixed)).toBeNull()
    expect(dominantJobPrefix(urls.slice(0, 2))).toBeNull()
  })
})

describe('sitemap parsing', () => {
  it('reads urlset, sitemapindex, CDATA and entities', () => {
    const urlset = `<?xml version="1.0"?><urlset><url><loc>https://acme.com/jobs/a?x=1&amp;y=2</loc></url><url><loc><![CDATA[https://acme.com/jobs/b]]></loc></url></urlset>`
    expect(parseSitemap(urlset)).toEqual({ urls: ['https://acme.com/jobs/a?x=1&y=2', 'https://acme.com/jobs/b'], children: [] })
    const index = `<sitemapindex><sitemap><loc>https://acme.com/s1.xml</loc></sitemap><sitemap><loc>https://acme.com/s2.xml.gz</loc></sitemap></sitemapindex>`
    expect(parseSitemap(index)).toEqual({ urls: [], children: ['https://acme.com/s1.xml', 'https://acme.com/s2.xml.gz'] })
  })

  it('takes Sitemap lines from robots.txt but only for the same site', () => {
    const robots = `User-agent: *\nDisallow: /admin\nSitemap: https://acme.com/sitemap_index.xml\nsitemap: /jobs-sitemap.xml\nSitemap: https://evil.example/sitemap.xml\n`
    expect(sitemapsFromRobots(robots, 'https://acme.com')).toEqual(['https://acme.com/sitemap_index.xml', 'https://acme.com/jobs-sitemap.xml'])
  })

  it('carries sitemap config through a recipe', () => {
    expect(sitemapConfigFrom({ pathHint: '/careers/positions', sitemapUrls: ['https://acme.com/s.xml', 3] })).toEqual({
      pathHint: '/careers/positions',
      sitemapUrls: ['https://acme.com/s.xml'],
    })
    expect(sitemapConfigFrom({})).toEqual({ pathHint: undefined, sitemapUrls: undefined })
  })
})

describe('crawlSitemaps', () => {
  afterEach(() => vi.unstubAllGlobals())

  function serve(files: Record<string, string | Buffer>) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        const body = files[url]
        if (body === undefined) return new Response('not found', { status: 404 })
        const bytes = typeof body === 'string' ? body : new Uint8Array(body)
        return new Response(bytes, { status: 200, headers: { 'content-type': url.endsWith('.gz') ? 'application/gzip' : 'text/xml' } })
      }),
    )
  }

  const urlset = (urls: string[]) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`

  it('follows robots.txt to a sitemap index, reads gzipped children, and sorts the URLs', async () => {
    const jobs = Array.from({ length: 4 }, (_, i) => `https://acme.com/careers/positions/engineer-${i}-backend`)
    serve({
      'https://acme.com/robots.txt': 'User-agent: *\nSitemap: https://acme.com/sitemap_index.xml\n',
      'https://acme.com/sitemap_index.xml': `<sitemapindex><sitemap><loc>https://acme.com/pages.xml</loc></sitemap><sitemap><loc>https://acme.com/careers-sitemap.xml.gz</loc></sitemap></sitemapindex>`,
      'https://acme.com/pages.xml': urlset(['https://acme.com/', 'https://acme.com/careers', 'https://acme.com/blog/jobs/how-to-hire', 'https://other.com/careers']),
      'https://acme.com/careers-sitemap.xml.gz': gzipSync(urlset(jobs)),
    })
    const crawl = await crawlSitemaps('https://acme.com')
    expect(crawl.entryPoints).toEqual(['https://acme.com/sitemap_index.xml'])
    expect(crawl.filesRead).toHaveLength(3)
    expect(crawl.jobUrls.sort()).toEqual(jobs.sort())
    expect(crawl.listingUrls).toEqual(['https://acme.com/careers'])
    expect(crawl.truncated).toBe(false)
  })

  it('falls back to conventional sitemap locations when robots.txt names none', async () => {
    serve({ 'https://acme.com/sitemap.xml': urlset(['https://acme.com/jobs/senior-engineer-1', 'https://acme.com/jobs/staff-engineer-2']) })
    const crawl = await crawlSitemaps('https://acme.com')
    expect(crawl.entryPoints).toEqual(['https://acme.com/sitemap.xml'])
    expect(crawl.jobUrls).toHaveLength(2)
  })

  it('reads job-looking sitemaps first when the file budget is small', async () => {
    const children = ['post-1', 'post-2', 'post-3', 'jobs'].map((n) => `<sitemap><loc>https://acme.com/${n}.xml</loc></sitemap>`).join('')
    serve({
      'https://acme.com/robots.txt': 'Sitemap: https://acme.com/index.xml',
      'https://acme.com/index.xml': `<sitemapindex>${children}</sitemapindex>`,
      'https://acme.com/jobs.xml': urlset(['https://acme.com/jobs/senior-engineer-1']),
      'https://acme.com/post-1.xml': urlset([]),
    })
    const crawl = await crawlSitemaps('https://acme.com', { maxFiles: 2 })
    expect(crawl.jobUrls).toEqual(['https://acme.com/jobs/senior-engineer-1'])
    expect(crawl.truncated).toBe(true)
  })

  it('returns an empty crawl for a site without sitemaps', async () => {
    serve({})
    const crawl = await crawlSitemaps('https://acme.com')
    expect(crawl).toMatchObject({ entryPoints: [], jobUrls: [], listingUrls: [], totalUrls: 0 })
  })
})

describe('company sources', () => {
  it('parses a Hacker News post with the company site in the header', () => {
    const html =
      'Acme Robotics (YC S21) | Senior Backend Engineer | London, UK | Hybrid | <a href="https:&#x2F;&#x2F;acme.com&#x2F;careers" rel="nofollow">https:&#x2F;&#x2F;acme.com&#x2F;careers</a><p>We build robots. Also see <a href="https://twitter.com/acme">twitter</a>'
    expect(parseHnPost(html)).toEqual({
      name: 'Acme Robotics',
      domain: 'acme.com',
      website: 'https://acme.com',
      careersUrl: 'https://acme.com/careers',
      region: 'uk',
      from: 'hn_hiring',
    })
  })

  it('uses an ATS link as a hint when no company site is given', () => {
    const html = 'Globex | Platform Engineer | Berlin | <a href="https://jobs.lever.co/globex/123">apply</a><p>Come build'
    const post = parseHnPost(html)
    expect(post).toMatchObject({ name: 'Globex', domain: null, region: 'eu', hint: { method: 'lever', atsSlug: 'globex' } })
  })

  it('ignores posts that are not in the header format, and unrelated links in the body', () => {
    expect(parseHnPost('We are hiring engineers, email me<p>thanks')).toBeNull()
    const press = 'Initech | Engineer | NYC | REMOTE<p>As covered by <a href="https://techcrunch.com/2026/initech">techcrunch</a>'
    expect(parseHnPost(press)).toBeNull()
  })

  it('keeps one candidate per unseen ATS board with a known location', () => {
    const known = new Set([boardKey(recipeFromUrl('https://boards.greenhouse.io/stripe')!)])
    const found = simplifyCandidates(
      [
        { company_name: 'Stripe', url: 'https://boards.greenhouse.io/stripe/jobs/1', locations: ['San Francisco, CA'] },
        { company_name: 'Vercel', url: 'https://boards.greenhouse.io/vercel/jobs/2', locations: ['New York, NY'] },
        { company_name: 'Vercel', url: 'https://boards.greenhouse.io/vercel/jobs/3', locations: ['Remote in USA'] },
        { company_name: 'Closed Co', url: 'https://jobs.lever.co/closedco/1', locations: ['Austin, TX'], active: false },
        { company_name: 'Toronto Co', url: 'https://jobs.lever.co/torontoco/1', locations: ['Toronto, Canada'] },
        { company_name: 'Custom ATS', url: 'https://careers.custom.example/1', locations: ['Austin, TX'] },
      ],
      known,
    )
    expect(found.map((c) => [c.name, c.hint?.method, c.hint?.atsSlug, c.region])).toEqual([
      ['Vercel', 'greenhouse', 'vercel', 'us'],
      ['Toronto Co', 'lever', 'torontoco', 'other'],
    ])
  })

  it('reads a Remote In Tech company file with its careers page', () => {
    const md = `---\ntitle: "10up"\nslug: 10up\nwebsite: https://10up.com/\ncareers_url: https://10up.com/careers/\nregion: europe\n---\n\n## Company blurb`
    expect(parseRemoteInTech(md)).toMatchObject({ name: '10up', domain: '10up.com', careersUrl: 'https://10up.com/careers/', from: 'remote_in_tech' })
    expect(parseRemoteInTech('no frontmatter')).toBeNull()
  })

  it('reads a16z portfolio companies from the embedded JSON and drops acquired or firm-owned listings', () => {
    const companies = [
      { name: 'Stripe', company_url: 'https://stripe.com', acquirer: '', stages: 'IPO' },
      { name: '11x', web: 'https://www.11x.ai/', acquirer: '', stages: ['Venture'] },
      { name: 'Amiato', company_url: 'https://arimo.com', acquirer: 'Amazon.com', stages: 'M&A' },
      { name: 'Secret', url: 'https://a16z.com/companies/secret/', acquirer: '', stages: 'Seed' },
      { name: 'Social only', url: 'https://twitter.com/socialonly', acquirer: '', stages: 'Seed' },
    ]
    const html = `<div data-companies="${JSON.stringify(companies).replace(/"/g, '&quot;')}"></div>`
    expect(parseA16zPortfolio(html).map((c) => [c.name, c.domain, c.from])).toEqual([
      ['Stripe', 'stripe.com', 'a16z'],
      ['11x', '11x.ai', 'a16z'],
    ])
  })

  it('falls back to window.a16z_portfolio_companies when data-companies is missing', () => {
    const html = `<script>window.a16z_portfolio_companies = ${JSON.stringify([
      { title: 'OpenAI', web: 'https://openai.com', acquirer: '', stages: ['Growth'] },
      { title: 'Bought', web: 'https://bought.example', stages: ['M&A'] },
    ])};</script>`
    expect(parseA16zPortfolio(html).map((c) => c.name)).toEqual(['OpenAI'])
    expect(parseA16zPortfolio('<html></html>')).toEqual([])
  })
})

describe('mining tracked companies for links', () => {
  const links = [
    ['/customers', 'Customers'],
    ['/partners/program', 'Partner program'],
    ['/integrations', 'Integrations'],
    ['/press', 'Press'],
    ['/about', 'About us'],
    ['/blog/how-we-work-with-partners-at-scale/part-2', 'Read more'],
    ['/our-investors', 'Investors'],
    ['/', 'Home'],
  ].map(([path, text]) => ({ url: `https://acme.com${path}`, text }))

  it('picks list-of-companies pages in order of reliability and skips press, about and articles', () => {
    expect(pickHubLinks([...links, { url: 'https://other.com/customers', text: 'Customers' }], 'https://acme.com')).toEqual([
      'https://acme.com/our-investors',
      'https://acme.com/customers',
      'https://acme.com/partners/program',
      'https://acme.com/integrations',
    ])
    expect(pickHubLinks(links, 'https://acme.com', 2)).toHaveLength(2)
  })

  it('collapses country variants and names we already track', () => {
    const known = new Set(['stripe'])
    expect(dedupeByLabel(['randstad.nl', 'randstad.com.au', 'stripe.com', 'oncentive.io', 'x.co'], known)).toEqual(['randstad.nl', 'oncentive.io'])
    expect(domainLabel('randstad.co.uk')).toBe('randstad')
  })

  it('ranks hiring sources and widely linked domains first, with a cap', () => {
    const p = (discovered_from: string, inboundLinks: number) => candidatePriority({ discovered_from, inboundLinks })
    expect(p('hn_hiring', 0)).toBeGreaterThan(p('outbound_link', 1))
    expect(p('outbound_link', 4)).toBeGreaterThan(p('outbound_link', 1))
    expect(p('outbound_link', 500)).toBe(p('outbound_link', 10))
  })

  it('keeps media, hosting subdomains and reference sites out of the candidates', () => {
    const html = ['https://businesswire.com/x', 'https://www.foxnews.com/y', 'https://g2.com/products/z', 'https://foo.webflow.io/', 'https://arxiv.org/abs/1', 'https://oncentive.io/', 'https://lovable.dev/']
      .map((u) => `<a href="${u}">l</a>`)
      .join('')
    expect(extractOutboundDomains(html, 'https://acme.com').map((d) => d.domain)).toEqual(['oncentive.io', 'lovable.dev'])
  })
})

describe('diagnosing a careers page with no readable source', () => {
  const page = (html: string) => ({ url: 'https://acme.com/careers', html: `<html><body>${html}</body></html>` })
  const home = { url: 'https://acme.com', html: '<html><body>We have no more openings in our hearts</body></html>' }

  it('names an unsupported ATS from a link', () => {
    expect(diagnoseNoSource([home, page('<a href="https://acme.bamboohr.com/careers/86">Apply</a>')])).toMatch(/BambooHR/)
  })

  it('recognises a careers page with no open roles, but not from scripts or the homepage', () => {
    expect(diagnoseNoSource([home, page("We don't currently have any openings. Sign up for updates.")])).toMatch(/no open roles/)
    expect(diagnoseNoSource([home, page('<script>var t = "no openings"</script><p>Join our team</p>')])).toBeNull()
    expect(diagnoseNoSource([home])).toBeNull()
  })
})

describe('diagnose on pathological pages', () => {
  it('stays fast on megabytes of inline base64', () => {
    const blob = 'A'.repeat(3_000_000)
    const started = Date.now()
    expect(unsupportedAts(blob)).toBeNull()
    expect(diagnoseNoSource([{ url: 'https://x.com', html: blob }, { url: 'https://x.com/careers', html: `<p>${blob}</p>` }])).toBeNull()
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
