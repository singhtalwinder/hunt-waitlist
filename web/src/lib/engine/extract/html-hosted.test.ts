import { describe, expect, it } from 'vitest'
import { extractHtmlJobs } from './html'

const row = (id: number, title: string, team: string, where: string, path = 'careers/jobdetails') =>
  `<a href="https://acme.hirebase.io/${path}/${id}"><div>${title}</div><div>${team}</div><div>${where}</div><span>Apply</span></a>`

describe('job links hosted off the careers page', () => {
  const page = `<html><body>
    <a href="https://www.linkedin.com/company/acme/jobs/123456">LinkedIn</a>
    ${row(101, 'Senior Product Manager', 'Product', 'India (remote)')}
    ${row(102, 'Enterprise Account Executive', 'Sales', 'US (remote)')}
    ${row(103, 'Founding Designer', 'Design', 'Remote', 'careers/applyjob')}
    <a href="https://acme.hirebase.io/careers/jobdetails/104">Send Resume</a>
  </body></html>`

  it('reads a cluster of job links on one other host as the page’s own list, titled by the row’s first text', () => {
    const jobs = extractHtmlJobs(page, 'https://www.acme.com/culture')
    expect(jobs.map((j) => j.title)).toEqual(['Senior Product Manager', 'Enterprise Account Executive', 'Founding Designer'])
    expect(jobs[0].url).toBe('https://acme.hirebase.io/careers/jobdetails/101')
  })

  it('ignores one or two stray links to another host', () => {
    const few = `<a href="https://acme.hirebase.io/careers/jobdetails/1">Backend Engineer</a><a href="https://acme.hirebase.io/careers/jobdetails/2">Data Engineer</a>`
    expect(extractHtmlJobs(few, 'https://www.acme.com/careers')).toEqual([])
  })

  it('ignores a host that is not linked as job pages', () => {
    const nav = [1, 2, 3, 4].map((i) => `<a href="https://docs.other.io/guides/getting-started-${i}">Product Manager guide ${i}</a>`).join('')
    expect(extractHtmlJobs(nav, 'https://www.acme.com/careers')).toEqual([])
  })

  it('leaves a known ATS to its adapter', () => {
    const known = [1, 2, 3].map((i) => `<a href="https://acme.keka.com/careers/jobdetails/${i}">Software Engineer ${i}</a>`).join('')
    expect(extractHtmlJobs(known, 'https://www.acme.com/careers')).toEqual([])
  })

  it('still reads same-site links the way it did', () => {
    const own = [1, 2, 3].map((i) => `<a href="/careers/jobs/${i}"><h3>Software Engineer ${i}</h3></a>`).join('')
    expect(extractHtmlJobs(own, 'https://www.acme.com/careers')).toHaveLength(3)
  })
})
