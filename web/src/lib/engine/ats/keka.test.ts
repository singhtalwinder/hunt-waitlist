import { describe, expect, it } from 'vitest'
import { findAtsFingerprints } from './fingerprint'
import { parseKeka } from './keka'
import { validateJobs } from '../validate'

const data = [
  {
    id: 144398,
    title: 'Senior Product Manager',
    description: '<div>Own the <b>roadmap</b></div>',
    departmentName: 'Product',
    jobLocations: [
      { id: 3005, name: 'India', city: 'Hyderabad', state: 'TG', countryCode: 'IN', countryName: 'India' },
      { id: 30200, name: 'Remote', city: 'Remote', state: 'Oregon', countryCode: 'US', countryName: 'United States' },
    ],
    jobType: 2,
    publishedOn: '2026-10-14T07:02:35.187Z',
  },
  { id: 130029, title: 'Software Engineer', description: '<p>Build</p>', departmentName: 'Engineering', jobLocations: [{ city: 'Hyderabad', state: 'TG', countryCode: 'IN', countryName: 'India' }] },
  { id: 39835, title: 'Future Open Roles', description: '<p>Tell us about yourself</p>', jobLocations: [] },
]

describe('Keka', () => {
  const jobs = validateJobs(parseKeka(data, 'zuddl')).valid

  it('reads the job page url, description, department, places and countries', () => {
    expect(jobs[0]).toMatchObject({
      externalId: '144398',
      url: 'https://zuddl.keka.com/careers/jobdetails/144398',
      title: 'Senior Product Manager',
      department: 'Product',
      location: 'Hyderabad, TG, India; Remote, Oregon, United States',
      workplace: 'remote',
      countryCodes: ['IN', 'US'],
    })
    expect(jobs[0].description).toContain('Own the roadmap')
    expect(jobs[0].postedAt).toContain('2026-10-14')
  })

  it('does not mistake an office-only job for a remote one', () => {
    expect(jobs[1]).toMatchObject({ title: 'Software Engineer', workplace: 'unknown', location: 'Hyderabad, TG, India' })
  })

  it('drops the talent-pool posting', () => {
    expect(jobs.map((j) => j.title)).not.toContain('Future Open Roles')
  })

  it('tolerates junk', () => {
    expect(parseKeka({}, 'zuddl')).toEqual([])
    expect(parseKeka([null, { title: 'No id' }], 'zuddl')).toEqual([])
  })

  it('is found from a careers page that links to its job pages', () => {
    const [fp] = findAtsFingerprints('<a href="https://zuddl.keka.com/careers/jobdetails/143767">Apply</a>')
    expect(fp).toMatchObject({ method: 'keka', slug: 'zuddl' })
    expect(findAtsFingerprints('<a href="https://www.keka.com/pricing"> https://app.keka.com/login')).toEqual([])
  })
})
