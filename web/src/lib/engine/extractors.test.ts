import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseAshby } from './ats/ashby'
import { parseBamboo } from './ats/bamboohr'
import { parseBreezy } from './ats/breezy'
import { findAtsFingerprints } from './ats/fingerprint'
import { parseGreenhouse } from './ats/greenhouse'
import { parseIcimsPage } from './ats/icims'
import { parseLever } from './ats/lever'
import { parseOraclePage, parseOracleUrl } from './ats/oracle'
import { parsePersonio } from './ats/personio'
import { parsePinpoint } from './ats/pinpoint'
import { parseRecruitee } from './ats/recruitee'
import { parseSmartRecruitersPage } from './ats/smartrecruiters'
import { parseTeamtailor } from './ats/teamtailor'
import { parseWorkable } from './ats/workable'
import { parseWorkdayPage, parseWorkdayUrl } from './ats/workday'
import { extractHtmlJobs, extractOutboundDomains } from './extract/html'
import { extractJsonLdJobs } from './extract/jsonld'
import { titleFromSlug } from './extract/sitemap'
import { htmlToText, normalizeUrl, rootDomain } from './text'
import { validateJobs } from './validate'

const fixture = (name: string) => readFileSync(join(__dirname, '__fixtures__', name), 'utf8')
const json = (name: string) => JSON.parse(fixture(name))

function expectAllValid(raw: ReturnType<typeof parseGreenhouse>) {
  const { valid, invalid } = validateJobs(raw)
  expect(invalid).toEqual([])
  expect(valid.length).toBe(raw.length)
  return valid
}

describe('ATS adapters (real API payloads)', () => {
  it('greenhouse: decodes entity-encoded HTML and keeps the gh_jid URL', () => {
    const jobs = expectAllValid(parseGreenhouse(json('greenhouse.json')))
    expect(jobs[0].title).toBe('Abuse Investigator')
    expect(jobs[0].externalId).toBe('8172510')
    expect(jobs[0].url).toContain('gh_jid=8172510')
    expect(jobs[0].description).not.toMatch(/&lt;|<h2>/)
    expect(jobs[0].description).toMatch(/Who we are/)
  })

  it('lever: maps workplace, country and description lists', () => {
    const jobs = expectAllValid(parseLever(json('lever.json')))
    expect(jobs[0].workplace).toBe('hybrid')
    expect(jobs[0].countryCodes).toEqual(['US'])
    expect(jobs[0].applyUrl).toMatch(/jobs\.lever\.co\/spotify/)
    expect(jobs[0].description).toMatch(/What You'll Do/)
  })

  it('ashby: remote flag and EU address', () => {
    const jobs = expectAllValid(parseAshby(json('ashby.json')))
    expect(jobs[0].workplace).toBe('remote')
    expect(jobs[0].employmentType).toBe('full_time')
    expect(jobs[0].location).toBe('Europe')
  })

  it('workable: location list and telecommuting', () => {
    const jobs = expectAllValid(parseWorkable(json('workable.json')))
    expect(jobs[0].externalId).toBe('81B46579FE')
    expect(jobs[0].workplace).toBe('remote')
    expect(jobs[0].countryCodes).toContain('FR')
  })

  it('smartrecruiters: builds stable public URLs', () => {
    const jobs = expectAllValid(parseSmartRecruitersPage('Ubisoft2', json('smartrecruiters.json')))
    expect(jobs[0].url).toBe(`https://jobs.smartrecruiters.com/Ubisoft2/${jobs[0].externalId}`)
    expect(jobs[0].countryCodes).toEqual(['CA'])
    expect(jobs[0].description).toBeNull()
  })

  it('recruitee: yearly salary and hybrid flag', () => {
    const jobs = expectAllValid(parseRecruitee(json('recruitee.json')))
    expect(jobs[0].salaryMin).toBe(100000)
    expect(jobs[0].salaryCurrency).toBe('EUR')
    expect(jobs[0].workplace).toBe('hybrid')
    expect(jobs[0].countryCodes).toEqual(['NL'])
  })

  it('workday: builds job URLs from externalPath and parses relative dates', () => {
    const cfg = { host: 'nvidia.wd5.myworkdayjobs.com', tenant: 'nvidia', site: 'NVIDIAExternalCareerSite' }
    const jobs = expectAllValid(parseWorkdayPage(cfg, json('workday.json')))
    expect(jobs[0].url).toMatch(/^https:\/\/nvidia\.wd5\.myworkdayjobs\.com\/NVIDIAExternalCareerSite\/job\//)
    expect(jobs[0].externalId).toBe('JR2028385')
    expect(jobs[0].workplace).toBe('remote')
    expect(jobs[0].postedAt).not.toBeNull()
  })

  it("parses the Workday API's own paths, which name the tenant before the site", () => {
    expect(parseWorkdayUrl('https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/jobs')).toEqual({
      host: 'nvidia.wd5.myworkdayjobs.com',
      tenant: 'nvidia',
      site: 'NVIDIAExternalCareerSite',
    })
  })

  it('parses Workday careers URLs with locale prefixes', () => {
    expect(parseWorkdayUrl('https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite')).toEqual({
      host: 'nvidia.wd5.myworkdayjobs.com',
      tenant: 'nvidia',
      site: 'NVIDIAExternalCareerSite',
    })
  })

  it('personio: reads the XML feed and yearly salary', () => {
    const jobs = expectAllValid(parsePersonio(fixture('personio.xml'), 'personio'))
    expect(jobs.length).toBeGreaterThan(0)
    expect(jobs[0].url).toMatch(/^https:\/\/personio\.jobs\.personio\.de\/job\//)
    const paid = jobs.find((j) => j.salaryMin)
    expect(paid?.salaryCurrency).toBe('EUR')
  })

  it('teamtailor: RSS locations and department', () => {
    const jobs = expectAllValid(parseTeamtailor(fixture('teamtailor.xml')))
    expect(jobs[0].title).toMatch(/foodora/i)
    expect(jobs[0].countryCodes).toContain('SE')
    expect(jobs[0].department).toBeTruthy()
  })

  it('breezy: remote flag and country code', () => {
    const jobs = expectAllValid(parseBreezy(json('breezy.json')))
    expect(jobs[0].url).toMatch(/breezy\.hr/)
    expect(jobs[0].countryCodes).toContain('US')
  })

  it('pinpoint: department from nested job and workplace', () => {
    const jobs = expectAllValid(parsePinpoint(json('pinpoint.json')))
    expect(jobs[0].url).toMatch(/pinpointhq\.com/)
    expect(jobs[0].workplace).toBe('onsite')
    expect(jobs[0].department).toBeTruthy()
  })

  it('bamboohr: builds careers URLs and onsite workplace', () => {
    const jobs = expectAllValid(parseBamboo(json('bamboohr.json'), 'acme'))
    expect(jobs[0].url).toBe('https://acme.bamboohr.com/careers/42')
    expect(jobs[0].workplace).toBe('onsite')
    expect(jobs[0].title).toMatch(/Nurse/)
  })

  it('icims: parses search cards and page count', () => {
    const { jobs, pages } = parseIcimsPage(fixture('icims.html'))
    expect(pages).toBe(6)
    expect(expectAllValid(jobs).length).toBeGreaterThan(0)
    expect(jobs[0].url).toMatch(/icims\.com\/jobs\//)
    expect(jobs[0].countryCodes).toContain('US')
  })

  it('oracle: builds Candidate Experience URLs', () => {
    const cfg = { host: 'jpmc.fa.oraclecloud.com', site: 'CX_1001', lang: 'en' }
    const { jobs, total } = parseOraclePage(cfg, json('oracle.json'))
    expect(total).toBeGreaterThan(0)
    expect(expectAllValid(jobs)[0].url).toMatch(/oraclecloud\.com\/hcmUI\/CandidateExperience\/en\/sites\/CX_1001\/job\//)
    expect(parseOracleUrl('https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1')).toEqual(cfg)
  })
})

describe('generic extractors', () => {
  it('html: finds job links, skips nav/blog/department links and dedupes', () => {
    const raw = extractHtmlJobs(fixture('careers-listing.html'), 'https://acme.com/careers')
    const { valid } = validateJobs(raw)
    expect(valid.map((j) => j.title).sort()).toEqual(['Data Scientist', 'Product Designer', 'Senior Backend Engineer'])
    expect(valid.find((j) => j.title === 'Senior Backend Engineer')?.location).toBe('London, United Kingdom')
  })

  it('html: finds outbound company domains but ignores social/noise', () => {
    const domains = extractOutboundDomains(fixture('careers-listing.html'), 'https://acme.com/careers').map((d) => d.domain)
    expect(domains).toEqual(['partner-co.io'])
  })

  it('jsonld: survives a broken block and reads @graph JobPosting', () => {
    const raw = extractJsonLdJobs(fixture('jsonld-job.html'), 'https://acme.com/careers/staff-platform-engineer')
    const [job] = expectAllValid(raw)
    expect(job.title).toBe('Staff Platform Engineer')
    expect(job.externalId).toBe('ACME-77')
    expect(job.workplace).toBe('remote')
    expect(job.salaryMin).toBe(210000)
    expect(job.countryCodes).toContain('US')
    expect(job.description).toMatch(/Build the platform/)
    expect(job.description).toMatch(/• Go/)
  })

  it('returns nothing for a page without jobs, but still fingerprints the embedded ATS', () => {
    const html = fixture('no-jobs.html')
    expect(extractHtmlJobs(html, 'https://acme.com/careers')).toEqual([])
    expect(findAtsFingerprints(html)[0]).toMatchObject({ method: 'greenhouse', slug: 'acmeinc' })
  })

  it('derives titles from sitemap slugs', () => {
    expect(titleFromSlug('https://acme.com/jobs/senior-backend-engineer-4821')).toBe('Senior Backend Engineer')
    expect(titleFromSlug('https://acme.com/jobs/12345')).toBeNull()
  })
})

describe('fingerprints', () => {
  it('detects each ATS from links', () => {
    const html = `
      <a href="https://jobs.lever.co/spotify">x</a>
      <a href="https://jobs.eu.lever.co/eucompany/123">x</a>
      <a href="https://jobs.ashbyhq.com/linear">x</a>
      <a href="https://apply.workable.com/huggingface/">x</a>
      <a href="https://careers.smartrecruiters.com/Ubisoft2">x</a>
      <a href="https://channable.recruitee.com/o/role">x</a>
      <a href="https://job-boards.greenhouse.io/stripe/jobs/1">x</a>
      <a href="https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/x">x</a>
      <a href="https://career-schwab.icims.com/jobs/1/job">x</a>
      <a href="https://personio.jobs.personio.de/job/1">x</a>
      <a href="https://foodora.teamtailor.com/jobs/1">x</a>
      <a href="https://breezy.breezy.hr/p/1">x</a>
      <a href="https://cazoo.pinpointhq.com/en/postings/1">x</a>
      <a href="https://acme.bamboohr.com/careers/1">x</a>
      <a href="https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/1">x</a>`
    const found = findAtsFingerprints(html).map((f) => `${f.method}:${f.slug}`)
    expect(found).toEqual(
      expect.arrayContaining([
        'lever:spotify',
        'lever:eucompany',
        'ashby:linear',
        'workable:huggingface',
        'smartrecruiters:Ubisoft2',
        'recruitee:channable',
        'greenhouse:stripe',
        'workday:nvidia',
        'icims:career-schwab',
        'personio:personio',
        'teamtailor:foodora',
        'breezy:breezy',
        'pinpoint:cazoo',
        'bamboohr:acme',
        'oracle:CX_1001',
      ]),
    )
    expect(findAtsFingerprints(html).find((f) => f.slug === 'eucompany')?.config).toEqual({ region: 'eu' })
    expect(findAtsFingerprints('https://www.icims.com/').map((f) => f.slug)).not.toContain('www')
  })
})

describe('validation', () => {
  it('strips field labels that careers pages put in front of the role', () => {
    const { valid } = validateJobs([
      {
        externalId: null,
        applyUrl: null,
        description: null,
        department: null,
        location: null,
        employmentType: null,
        postedAt: null,
        salaryMin: null,
        salaryMax: null,
        salaryCurrency: null,
        workplace: 'unknown',
        countryCodes: [],
        url: 'https://careers.example.com/jobs/1',
        title: 'Title: Senior Partner Operations Analyst',
      },
    ])
    expect(valid[0]?.title).toBe('Senior Partner Operations Analyst')
  })

  it('quarantines bad rows without dropping good ones', () => {
    const { valid, invalid } = validateJobs([
      { title: 'Engineer', url: 'https://a.com/jobs/1', workplace: 'unknown', countryCodes: [] },
      { title: 'x', url: 'not a url' },
      { title: '12345', url: 'https://a.com/jobs/2', workplace: 'unknown', countryCodes: [] },
    ].map((j) => ({ externalId: null, applyUrl: null, description: null, department: null, location: null, employmentType: null, postedAt: null, salaryMin: null, salaryMax: null, salaryCurrency: null, ...j })))
    expect(valid).toHaveLength(1)
    expect(invalid).toHaveLength(2)
  })

  it('normalises tracking params and trailing slashes', () => {
    expect(normalizeUrl('https://www.Acme.com/jobs/1/?utm_source=x&b=2&a=1#top')).toBe('https://acme.com/jobs/1?a=1&b=2')
  })

  it('rootDomain keeps the registrable part under country suffixes', () => {
    expect(rootDomain('https://careers.acme.com/jobs')).toBe('acme.com')
    expect(rootDomain('jobs.acme.co.uk')).toBe('acme.co.uk')
    expect(rootDomain('https://www.grafana.org.cn')).toBe('grafana.org.cn')
    expect(rootDomain('hitachi.or.jp')).toBe('hitachi.or.jp')
    expect(rootDomain('acme.k12.ga.us')).toBe('k12.ga.us')
    expect(rootDomain('boards.greenhouse.io')).toBe('greenhouse.io')
    expect(rootDomain('careers.acme.de')).toBe('acme.de')
  })

  it('htmlToText keeps structure', () => {
    expect(htmlToText('<p>Hello</p><ul><li>One</li><li>Two</li></ul>')).toBe('Hello\n• One\n• Two')
  })
})
