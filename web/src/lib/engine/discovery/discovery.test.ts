import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SLUG_PROBE_METHODS } from '../detect'
import { extractOutboundDomains } from '../extract/html'
import { sitemapConfigFrom } from '../extract/sitemap'
import { diagnoseNoSource, unsupportedAts } from './diagnose'
import { candidatePriority, dedupeByLabel, domainLabel, pickHubLinks } from './links'
import { evaluationFlags, LISTED_PRIORITY, pastEvaluationBudget } from './run'
import { crawlSitemaps, parseSitemap, sitemapsFromRobots } from './sitemaps'
import { boardKey, orderWikidataJobs, parseA16zPortfolio, secCandidates, secDisplayName, pickDomainMatch, secNameVariants, wikidataCandidates, wikidataJobs, wikidataListedQuery, wikidataKindQuery, wikidataQuery, parseHnPost, parseRemoteInTech, recipeFromUrl, simplifyCandidates } from './sources'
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

describe('evaluation time budget', () => {
  it('stops starting new companies once the budget is gone, and never without one', () => {
    const started = 1_000_000
    expect(pastEvaluationBudget(started, 25 * 60_000, started + 24 * 60_000)).toBe(false)
    expect(pastEvaluationBudget(started, 25 * 60_000, started + 25 * 60_000)).toBe(true)
    expect(pastEvaluationBudget(started, undefined, started + 99 * 60_000)).toBe(false)
  })

  it('does not slug-probe Workable, whose host is globally paced', () => {
    expect(SLUG_PROBE_METHODS).not.toContain('workable')
    expect(SLUG_PROBE_METHODS).toContain('greenhouse')
  })
})

describe('evaluation tiers', () => {
  const escalate = { regions: ['eu', 'other'], allowBrowser: true, allowLlm: true, allowAgent: true }

  it('keeps the plain pass for US and UK companies', () => {
    expect(evaluationFlags('us', {}, escalate)).toEqual({})
    expect(evaluationFlags('uk', {}, escalate)).toEqual({})
    expect(evaluationFlags(null, {}, escalate)).toEqual({})
  })

  it('uses the browser, model and agent for the regions the plain pass misses', () => {
    for (const region of ['other', 'eu']) {
      expect(evaluationFlags(region, {}, escalate)).toEqual({ allowBrowser: true, allowLlm: true, allowAgent: true })
    }
  })

  it('gives an unknown-region company the heavy pass only when its country is one candidates picked', () => {
    const policy = { regions: ['eu', 'other', 'unknown'], demandOnly: ['unknown'], allowBrowser: true, allowLlm: true, allowAgent: true }
    const demanded = new Set(['JP', 'IN'])
    expect(evaluationFlags('unknown', {}, policy, { country: 'JP', demanded })).toEqual({ allowBrowser: true, allowLlm: true, allowAgent: true })
    expect(evaluationFlags('unknown', {}, policy, { country: 'jp', demanded })).toEqual({ allowBrowser: true, allowLlm: true, allowAgent: true })
    expect(evaluationFlags('unknown', {}, policy, { country: 'FR', demanded })).toEqual({})
    expect(evaluationFlags('unknown', {}, policy, { country: null, demanded })).toEqual({})
    expect(evaluationFlags('unknown', {}, policy)).toEqual({})
    // The other escalated regions are unaffected.
    expect(evaluationFlags('eu', {}, policy, { country: 'FR', demanded })).toEqual({ allowBrowser: true, allowLlm: true, allowAgent: true })
  })

  it('gives a listed company the heavy pass whatever its region or country', () => {
    const heavy = { allowBrowser: true, allowLlm: true, allowAgent: true }
    for (const region of ['us', 'uk', 'eu', 'other', 'unknown', null]) expect(evaluationFlags(region, {}, escalate, { listed: true }), String(region)).toEqual(heavy)
    // An unknown-region company in a country nobody picked is the case that is otherwise left on the plain pass.
    expect(evaluationFlags('unknown', {}, { ...escalate, demandOnly: ['unknown'] }, { country: 'FR', demanded: new Set(['JP']), listed: true })).toEqual(heavy)
    expect(evaluationFlags('us', {}, escalate, { listed: false })).toEqual({})
    // Without a policy there is nothing to escalate to.
    expect(evaluationFlags('us', { allowBrowser: true }, undefined, { listed: true })).toEqual({ allowBrowser: true })
  })

  it('never turns off something the caller asked for, and does nothing without a policy', () => {
    expect(evaluationFlags('us', { allowBrowser: true }, escalate)).toEqual({ allowBrowser: true })
    expect(evaluationFlags('other', { allowBrowser: true }, { regions: ['other'] })).toEqual({ allowBrowser: true, allowLlm: undefined, allowAgent: undefined })
    expect(evaluationFlags('other', { allowLlm: true })).toEqual({ allowLlm: true })
  })
})

describe('Wikidata coverage', () => {
  const jobs = wikidataJobs()

  it('reads employers of any size, down to a handful of staff', () => {
    expect(wikidataQuery(['Q668'], 1, 50)).toContain('?employees >= 1 && ?employees < 50')
    expect(wikidataQuery(['Q668'], 50_000, null)).toContain('?employees >= 50000')
    const labels = jobs.map((j) => j.label)
    expect(labels).toContain('1+ employees')
    expect(labels).toContain('company')
    expect(labels).toContain('bank')
  })

  it('also reads companies that state no employee count', () => {
    const q = wikidataKindQuery(['Q8646'], 'Q4830453', 0)
    expect(q).toContain('?item wdt:P31 wd:Q4830453')
    expect(q).not.toContain('P1128')
    // Not every company has an English name; that must not drop it.
    expect(q).toContain('OPTIONAL { ?item rdfs:label ?name')
  })

  it('pages without overlap', () => {
    expect(wikidataKindQuery(['Q668'], 'Q783794', 0, 1000)).toContain('ORDER BY ?item LIMIT 1000 OFFSET 0')
    expect(wikidataKindQuery(['Q668'], 'Q783794', 2, 1000)).toContain('ORDER BY ?item LIMIT 1000 OFFSET 2000')
  })

  it('runs the thinnest regions first and rotates the start so a budget never starves the same queries', () => {
    const order = (day: number) => orderWikidataJobs(jobs, day).map((j) => j.region)
    const regions = order(0)
    expect(regions.indexOf('us')).toBeGreaterThan(regions.lastIndexOf('other'))
    expect(regions.indexOf('eu')).toBeGreaterThan(regions.lastIndexOf('other'))
    expect(regions.lastIndexOf('eu')).toBeLessThan(regions.indexOf('uk'))
    const first = (day: number) => orderWikidataJobs(jobs, day)[0]
    expect(first(0)).not.toBe(first(1))
    expect(orderWikidataJobs(jobs, 0)).toHaveLength(jobs.length)
  })
})

describe('Listed companies', () => {
  it('reads everything on a stock exchange, taking the country from the headquarters when the company has none', () => {
    const q = wikidataListedQuery(0)
    expect(q).toContain('?item wdt:P414 ?exchange')
    expect(q).toContain('OPTIONAL { ?item wdt:P17 ?own }')
    expect(q).toContain('?item wdt:P159 ?hq . ?hq wdt:P17 ?viaHq')
    expect(q).toContain('COALESCE(?own, ?viaHq)')
    // A company with no country must not drop out of the result.
    expect(q).not.toMatch(/\n\s+\?item wdt:P17 \?country/)
  })

  it('pages without overlap', () => {
    expect(wikidataListedQuery(2, 1000)).toContain('ORDER BY ?item LIMIT 1000 OFFSET 2000')
  })

  it('gives each company the region of its own country when no region is given', () => {
    const row = (website: string, iso?: string) => ({ website: { value: website }, ...(iso ? { iso: { value: iso } } : {}) })
    const out = wikidataCandidates([row('https://acme.com', 'US'), row('https://beta.co.uk', 'GB'), row('https://gamma.de', 'DE'), row('https://delta.jp', 'JP'), row('https://epsilon.com')], null)
    expect(Object.fromEntries(out.map((c) => [c.domain, c.region]))).toEqual({ 'acme.com': 'us', 'beta.co.uk': 'uk', 'gamma.de': 'eu', 'delta.jp': 'other', 'epsilon.com': 'unknown' })
  })

  it('still labels every row with the given region when one is', () => {
    expect(wikidataCandidates([{ website: { value: 'https://acme.com' }, iso: { value: 'DE' } }], 'us')[0].region).toBe('us')
  })
})

describe('SEC list', () => {
  const fields = ['cik', 'name', 'ticker', 'exchange']
  const data = {
    fields,
    data: [
      [320193, 'Apple Inc.', 'AAPL', 'Nasdaq'],
      [1045810, 'NVIDIA CORP', 'NVDA', 'Nasdaq'],
      [1652044, 'Alphabet Inc.', 'GOOGL', 'Nasdaq'],
      [1652044, 'Alphabet Inc.', 'GOOG', 'Nasdaq'],
      [1543151, 'Uber Technologies, Inc', 'UBER', 'NYSE'],
      [1, 'Sprott Physical Gold Trust', 'PHYS', 'NYSE'],
      [2, 'SPDR S&P 500 ETF Trust', 'SPY', 'NYSE'],
      [3, 'Some Pink Sheet Co', 'PINK', 'OTC'],
      [4, 'No Exchange Corp', 'NONE', null],
      [5, 'Acme Acquisition Corp', 'ACMEU', 'Nasdaq'],
    ],
  }

  it('cleans legal suffixes and capital letters from names', () => {
    expect(secDisplayName('NVIDIA CORP')).toBe('Nvidia')
    expect(secDisplayName('AMAZON COM INC')).toBe('Amazon')
    expect(secDisplayName('ELI LILLY & Co')).toBe('Eli Lilly')
    expect(secDisplayName('JPMORGAN CHASE & CO')).toBe('Jpmorgan Chase')
    expect(secDisplayName('Apple Inc.')).toBe('Apple')
    expect(secDisplayName('Uber Technologies, Inc')).toBe('Uber Technologies')
    expect(secDisplayName('Alphabet Inc.')).toBe('Alphabet')
    expect(secDisplayName('Berkshire Hathaway Inc /DE/')).toBe('Berkshire Hathaway')
  })

  it('also tries the name without a generic last word', () => {
    expect(secNameVariants('Uber Technologies, Inc')).toEqual(['Uber Technologies', 'Uber'])
    expect(secNameVariants('AMAZON COM INC')).toEqual(['Amazon'])
    expect(secNameVariants('Apple Inc.')).toEqual(['Apple'])
  })

  it('keeps listed US operating companies once each, in the SEC order, and drops funds, shells and unlisted names', () => {
    const out = secCandidates(data)
    expect(out.map((c) => c.name)).toEqual(['Apple', 'Nvidia', 'Alphabet', 'Uber Technologies'])
    expect(out[3].aliases).toEqual(['Uber'])
    expect(out.every((c) => c.domain === null && c.region === 'us' && c.country === 'US' && c.from === 'sec')).toBe(true)
  })

  it('fails loudly when the list changes shape', () => {
    expect(() => secCandidates({ fields: ['x'], data: [] })).toThrow(/unexpected shape/)
  })
})

describe('candidate order for listed companies', () => {
  it('ranks a listed company above everything the other signals can add up to', () => {
    const everythingElse = candidatePriority({ discovered_from: 'industry_seeds', inboundLinks: 99 }) + 4 + 4 + 5
    expect(LISTED_PRIORITY).toBeGreaterThan(everythingElse)
    expect(LISTED_PRIORITY).toBeLessThan(1_000_000)
  })
})

describe('picking a website from name suggestions', () => {
  const suggest = (...pairs: [string, string][]) => pairs.map(([name, domain]) => ({ name, domain }))

  it('prefers the main site over a regional twin listed first', () => {
    expect(pickDomainMatch(suggest(['Amazon', 'amazon.fr'], ['Amazon', 'amazon.com'], ['Amazon', 'amazon.co.uk']), 'Amazon')).toBe('amazon.com')
    expect(pickDomainMatch(suggest(['Mastercard', 'mastercard.com.au'], ['Mastercard', 'mastercard.com']), 'Mastercard')).toBe('mastercard.com')
  })

  it('keeps the most popular suggestion when the others are different sites, not twins', () => {
    expect(pickDomainMatch(suggest(['Alphabet', 'abc.xyz'], ['Alphabet', 'alphabet.com']), 'Alphabet')).toBe('abc.xyz')
    expect(pickDomainMatch(suggest(['Meta', 'meta.com'], ['Meta', 'metacareers.com']), 'Meta')).toBe('meta.com')
    expect(pickDomainMatch(suggest(['Meta', 'metacareers.com'], ['Meta', 'meta.com']), 'Meta')).toBe('metacareers.com')
  })

  it('keeps a country site when it is the only one, and never takes a name that is not exactly the company', () => {
    expect(pickDomainMatch(suggest(['Bol', 'bol.com'], ['Bol', 'bol.nl']), 'Bol')).toBe('bol.com')
    expect(pickDomainMatch(suggest(['Uber Eats', 'ubereats.com'], ['Uberduck', 'uberduck.ai']), 'Uber')).toBeNull()
    expect(pickDomainMatch(suggest(['Rakuten', 'rakuten.co.jp']), 'Rakuten')).toBe('rakuten.co.jp')
    expect(pickDomainMatch([], 'Anything')).toBeNull()
  })
})
