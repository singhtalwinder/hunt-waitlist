import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateJobs } from '../validate'
import { findAtsFingerprints } from './fingerprint'
import { parseYcJobs, parseYcSalary, readInertiaPage } from './yc'

const page = readFileSync(join(__dirname, '../__fixtures__/yc-jobs.html'), 'utf8')

describe('YC job page', () => {
  it('reads the data the page embeds, entities and all', () => {
    const data = readInertiaPage(page)
    expect(data?.component).toBe('WaasShowJobsPage')
    expect((data?.props as { company: { website: string } }).company.website).toBe('https://usemargin.com/')
  })

  it('has no data to read on a page that is not an Inertia page', () => {
    expect(readInertiaPage('<html><body>Not found</body></html>')).toBeNull()
    expect(readInertiaPage('<div data-page="{not json">')).toBeNull()
  })

  it('turns each opening into a valid job with its pay, place and kind of work', () => {
    const jobs = validateJobs(parseYcJobs(readInertiaPage(page)));
    expect(jobs.invalid).toEqual([])
    expect(jobs.valid).toHaveLength(2)
    const [first] = jobs.valid
    expect(first).toMatchObject({
      externalId: '116476',
      title: 'Software Engineer (new grad)',
      url: 'https://www.ycombinator.com/companies/margin/jobs/cT2azkX-software-engineer-new-grad',
      applyUrl: null,
      department: 'Engineering',
      location: 'New York, NY, US',
      // A city doesn't say whether the role is onsite, so it isn't claimed to be.
      workplace: 'unknown',
      employmentType: 'Full-time',
      salaryMin: 110_000,
      salaryMax: 180_000,
      salaryCurrency: 'USD',
      countryCodes: ['US'],
    })
  })

  it('skips an opening with no link or no title', () => {
    expect(parseYcJobs({ props: { jobPostings: [{ id: 1, title: 'Engineer' }, { id: 2, url: '/companies/a/jobs/2' }] } })).toEqual([])
  })

  it('finds no jobs when the company has none', () => {
    expect(parseYcJobs({ props: { jobPostings: [] } })).toEqual([])
    expect(parseYcJobs(null)).toEqual([])
  })

  it('marks remote roles and reads every country of a multi-place job', () => {
    const [remote, multi] = validateJobs(
      parseYcJobs({
        props: {
          jobPostings: [
            { id: 1, title: 'Designer', url: '/companies/a/jobs/1', location: 'Remote' },
            { id: 2, title: 'Account Executive', url: '/companies/a/jobs/2', location: 'New York, NY, US / London, England, GB' },
          ],
        },
      }),
    ).valid
    expect(remote.workplace).toBe('remote')
    expect(multi.countryCodes).toEqual(['US', 'GB'])
  })
})

describe('YC pay ranges', () => {
  it('reads a yearly range in thousands', () => {
    expect(parseYcSalary('$110K - $180K')).toEqual({ min: 110_000, max: 180_000, currency: 'USD' })
    expect(parseYcSalary('€90K - €120K')).toEqual({ min: 90_000, max: 120_000, currency: 'EUR' })
    expect(parseYcSalary('£75K')).toEqual({ min: 75_000, max: 75_000, currency: 'GBP' })
  })

  it('reads whole amounts', () => {
    expect(parseYcSalary('$120,000 - $150,000')).toEqual({ min: 120_000, max: 150_000, currency: 'USD' })
    expect(parseYcSalary('$1.5M')).toEqual({ min: 1_500_000, max: 1_500_000, currency: 'USD' })
  })

  it('has nothing to say about text that is not pay, or is clearly not a yearly figure', () => {
    const none = { min: null, max: null, currency: null }
    expect(parseYcSalary(null)).toEqual(none)
    expect(parseYcSalary('Competitive')).toEqual(none)
    expect(parseYcSalary('$25 / hour')).toEqual(none)
  })
})

describe('YC fingerprints', () => {
  const find = (text: string) => findAtsFingerprints(text).map((f) => `${f.method}:${f.slug}`)

  it('recognises a link to a company jobs page, on either host', () => {
    expect(find('<a href="https://www.ycombinator.com/companies/margin/jobs">Careers</a>')).toEqual(['yc:margin'])
    expect(find('https://www.ycombinator.com/companies/agnost-ai/jobs/xyz-engineer')).toEqual(['yc:agnost-ai'])
    expect(find('<a href="https://www.workatastartup.com/companies/duckie">We are hiring</a>')).toEqual(['yc:duckie'])
  })

  it('ignores a profile badge and the directory, which say nothing about who is hiring', () => {
    expect(find('<a href="https://www.ycombinator.com/companies/margin">Backed by Y Combinator</a>')).toEqual([])
    expect(find('https://www.ycombinator.com/companies/industry/fintech/jobs https://www.ycombinator.com/jobs https://www.ycombinator.com/companies')).toEqual([])
    expect(find('https://www.workatastartup.com/jobs https://www.workatastartup.com/companies/industry')).toEqual([])
  })
})
