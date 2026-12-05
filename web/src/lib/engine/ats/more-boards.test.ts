import { describe, expect, it } from 'vitest'
import { findAtsFingerprints } from './fingerprint'
import { parseGem } from './gem'
import { parseHibob } from './hibob'
import { parseJazzhr } from './jazzhr'
import { parseJobvite } from './jobvite'
import { parsePaylocity, readPageData } from './paylocity'
import { parseRippling } from './rippling'
import { parseZohoRecruit } from './zohorecruit'
import { validateJobs } from '../validate'

const valid = (jobs: ReturnType<typeof parseGem>) => validateJobs(jobs).valid

describe('Gem', () => {
  const data = [
    {
      id: 'abc',
      absolute_url: 'https://jobs.gem.com/acme/abc',
      title: 'Collections Specialist',
      content: '<p>Chase <b>payments</b></p>',
      departments: [{ name: 'Finance' }],
      location: { name: 'Atlanta, United States' },
      location_type: 'remote',
      offices: [{ name: 'Georgia', location: { name: 'Atlanta, United States' } }, { name: 'Texas', location: { name: 'Dallas, United States' } }],
      employment_type: 'full_time',
      first_published_at: '2026-08-26T15:40:57.137Z',
    },
  ]
  it('reads the description, every office and the work style', () => {
    const [job] = valid(parseGem(data))
    expect(job.title).toBe('Collections Specialist')
    expect(job.description).toContain('Chase')
    expect(job.location).toBe('Atlanta, United States; Dallas, United States')
    expect(job.workplace).toBe('remote')
    expect(job.countryCodes).toEqual(['US'])
    expect(job.department).toBe('Finance')
  })
})

describe('Rippling', () => {
  const row = (uuid: string, name: string, place: string) => ({
    uuid,
    name,
    url: `https://ats.rippling.com/acme/jobs/${uuid}`,
    department: { label: 'Ops' },
    workLocation: { label: place },
  })
  it('merges the one-row-per-location listing into one job with all locations', () => {
    const jobs = parseRippling([row('1', 'Engineer', 'Remote (United States)'), row('1', 'Engineer', 'Brisbane, CA'), row('2', 'Designer', 'Remote (Canada)')])
    expect(jobs).toHaveLength(2)
    expect(jobs[0]).toMatchObject({ externalId: '1', location: 'Remote (United States); Brisbane, CA', workplace: 'unknown' })
    expect(jobs[1]).toMatchObject({ externalId: '2', workplace: 'remote' })
    expect(valid(jobs)).toHaveLength(2)
  })
})

describe('HiBob', () => {
  it('reads the ads with their description, site and country', () => {
    const [job] = valid(
      parseHibob(
        { jobAdDetails: [{ id: 'x1', title: 'Head of Ops', department: 'CEO Office', site: 'Abu Dhabi', country: 'United Arab Emirates', description: 'Run <b>ops</b>', employmentType: 'Permanent', workspaceType: 'hybrid' }] },
        'appliedai',
      ),
    )
    expect(job.url).toBe('https://appliedai.careers.hibob.com/jobs/x1')
    expect(job.location).toBe('Abu Dhabi, United Arab Emirates')
    expect(job.countryCodes).toEqual(['AE'])
    expect(job.workplace).toBe('hybrid')
  })
})

describe('JazzHR', () => {
  const html = `<ul>
    <li class="list-group-item"><div class="department-heading"><h3>Engineering&nbsp;</h3></div>
      <h3 class='list-group-item-heading'><a href="https://acme.applytojob.com/apply/H3l7aXGiUj/Senior-Java">Senior Java Engineer</a></h3>
      <ul class='list-inline list-group-item-text'><li><i class='fa fa-map-marker'></i>Denver, CO</li></ul></li>
    <li class="list-group-item"><h3 class='list-group-item-heading'><a href="https://acme.applytojob.com/apply/omw6jpimGs/Staff">Staff Engineer</a></h3>
      <ul class='list-inline list-group-item-text'><li><i class='fa fa-map-marker'></i>Remote</li></ul></li>
  </ul>`
  it('carries a department heading down to the rows after it', () => {
    const jobs = valid(parseJazzhr(html))
    expect(jobs.map((j) => [j.title, j.location, j.department, j.workplace])).toEqual([
      ['Senior Java Engineer', 'Denver, CO', 'Engineering', 'unknown'],
      ['Staff Engineer', 'Remote', 'Engineering', 'remote'],
    ])
    expect(jobs[0].externalId).toBe('H3l7aXGiUj')
  })
})

describe('Jobvite', () => {
  const html = `<h3>Engineering</h3><table class="jv-job-list"><tbody>
    <tr><td class="jv-job-list-name"><a href="/acme/job/oy87zfw6">Autonomous Systems Engineer</a></td><td class="jv-job-list-location">Boston, Massachusetts</td></tr>
    <tr><td class="jv-job-list-name"><a href="/acme/job/o8NpAfwE">Computer Vision Engineer</a></td><td class="jv-job-list-location">Hybrid Remote<span>,</span> Boston, Massachusetts</td></tr>
  </tbody></table>`
  it('makes absolute URLs and splits the work style off the location', () => {
    const jobs = valid(parseJobvite(html, 'acme'))
    expect(jobs[0].url).toBe('https://jobs.jobvite.com/acme/job/oy87zfw6')
    expect(jobs[0]).toMatchObject({ department: 'Engineering', location: 'Boston, Massachusetts', workplace: 'unknown' })
    expect(jobs[1]).toMatchObject({ location: 'Boston, Massachusetts', workplace: 'hybrid' })
  })
})

describe('Zoho Recruit', () => {
  const rows = [
    { id: '1', Posting_Title: 'Sales Rep', Job_Description: '<p>Sell things</p>', City: 'Berlin', State: null, Country: 'Germany', Job_Type: 'Full time', Remote_Job: false, Publish: true, Date_Opened: '2026-06-29' },
    { id: '2', Posting_Title: 'Hidden', Publish: false },
  ]
  const html = `<input id="jobs" type="hidden" value="${JSON.stringify(rows).replace(/"/g, '&#34;')}">`
  it('reads the embedded JSON, skipping unpublished openings, and keeps the regional domain in URLs', () => {
    const jobs = valid(parseZohoRecruit(html, 'acme', 'eu'))
    expect(jobs).toHaveLength(1)
    expect(jobs[0]).toMatchObject({ title: 'Sales Rep', url: 'https://acme.zohorecruit.eu/jobs/Careers/1', location: 'Berlin, Germany', employmentType: 'Full time' })
    expect(jobs[0].description).toContain('Sell things')
    expect(jobs[0].countryCodes).toEqual(['DE'])
  })
  it('returns nothing for a page without the jobs input or with bad JSON', () => {
    expect(parseZohoRecruit('<html></html>', 'acme')).toEqual([])
    expect(parseZohoRecruit('<input id="jobs" value="not json">', 'acme')).toEqual([])
  })
})

describe('Paylocity', () => {
  const page = { Jobs: [{ JobId: 4075144, JobTitle: 'Regional VP', LocationName: '', PublishedDate: '2026-11-06T08:47:43-06:00', HiringDepartment: null, JobLocation: { City: 'Austin', State: 'TX', Country: 'USA' }, IsRemote: true }] }
  it('finds window.pageData even when a string holds a closing brace', () => {
    const html = `<script>var x = 1;\nwindow.pageData = ${JSON.stringify({ ...page, Note: 'a } brace "quoted"' })};\nwindow.other = {};</script>`
    expect(readPageData(html)?.Jobs).toHaveLength(1)
    expect(readPageData('<html></html>')).toBeNull()
  })
  it('builds the details URL and a location from the city, state and country', () => {
    const [job] = valid(parsePaylocity(page))
    expect(job.url).toBe('https://recruiting.paylocity.com/Recruiting/Jobs/Details/4075144')
    expect(job.location).toBe('Austin, TX, USA')
    expect(job.workplace).toBe('remote')
    expect(job.countryCodes).toEqual(['US'])
  })
})

describe('fingerprints for the newer boards', () => {
  const find = (text: string) => findAtsFingerprints(text).map((f) => `${f.method}:${f.slug}`)
  it('finds each vendor from a link on the company site', () => {
    expect(find('<a href="https://jobs.gem.com/snout">')).toEqual(['gem:snout'])
    expect(find('<a href="https://ats.rippling.com/en-GB/acme-co/jobs">')).toEqual(['rippling:acme-co'])
    expect(find('<a href="https://ats.rippling.com/mytra/jobs/c6ab">')).toEqual(['rippling:mytra'])
    expect(find('<a href="https://appliedai.careers.hibob.com/jobs">')).toEqual(['hibob:appliedai'])
    expect(find('<a href="https://fusionauth.applytojob.com/apply">')).toEqual(['jazzhr:fusionauth'])
    expect(find('<a href="https://jobs.jobvite.com/careers/asus/jobs">')).toEqual(['jobvite:asus'])
    expect(find('<a href="https://jobs.jobvite.com/asus">')).toEqual(['jobvite:asus'])
    expect(find('<a href="https://recruiting.paylocity.com/recruiting/jobs/All/6c145714-573e-4b31-8823-3cd59fbceef7/PCS">')).toEqual(['paylocity:6c145714-573e-4b31-8823-3cd59fbceef7'])
  })
  it('keeps the Zoho regional domain', () => {
    const [fp] = findAtsFingerprints('<a href="https://unit21.zohorecruit.eu/jobs/Careers">')
    expect(fp).toMatchObject({ method: 'zohorecruit', slug: 'unit21', config: { tld: 'eu' } })
  })
  it("ignores the vendors' own sites and per-job links", () => {
    expect(find('<a href="https://www.zohorecruit.com">https://app.applytojob.com https://careers.hibob.com https://recruiting.paylocity.com/Recruiting/Jobs/Details/4075144')).toEqual([])
  })
})
