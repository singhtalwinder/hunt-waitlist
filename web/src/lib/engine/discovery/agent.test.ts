import { describe, expect, it } from 'vitest'
import { findAtsFingerprints } from '../ats/fingerprint'
import { pageUrl, paginationFrom } from '../extract'
import { extractHtmlJobs } from '../extract/html'
import { derivePagination } from './agent'

describe('AI discovery helpers', () => {
  it('derives an offset pagination rule from a next link', () => {
    const rule = derivePagination('https://jobs.example.com/search/', 'https://jobs.example.com/search/?q=&startrow=25')
    expect(rule).toEqual({ pageParam: 'startrow', pageStyle: 'offset', pageStep: 25 })
  })

  it('derives a page-number rule and builds the URLs for it', () => {
    const rule = derivePagination('https://example.com/careers?page=1', 'https://example.com/careers?page=2')!
    expect(rule).toEqual({ pageParam: 'page', pageStyle: 'page', pageStart: 1 })
    const pagination = paginationFrom(rule)!
    expect(pageUrl('https://example.com/careers?page=1', pagination, 1)).toBe('https://example.com/careers?page=2')
    expect(pageUrl('https://example.com/careers?page=1', pagination, 2)).toBe('https://example.com/careers?page=3')
  })

  it('builds offset URLs in steps', () => {
    const pagination = paginationFrom({ pageParam: 'startrow', pageStyle: 'offset', pageStep: 25 })!
    expect(pageUrl('https://jobs.example.com/search/?q=', pagination, 2)).toContain('startrow=50')
  })

  it('gives no rule when nothing numeric changed', () => {
    expect(derivePagination('https://example.com/jobs', 'https://example.com/jobs?sort=new')).toBeNull()
    expect(derivePagination('https://example.com/jobs', null)).toBeNull()
  })

  it('extracts jobs under a learned prefix and slug rule, skipping nav pages under the same prefix', () => {
    const html = `
      <a href="/jobs/browse-our-vacancies"><h3>Browse our vacancies</h3></a>
      <a href="/jobs/postdoctoral-research-fellow-nr49860"><h3>Postdoctoral Research Fellow</h3></a>
      <a href="/jobs/senior-lecturer-le51777"><h3>Senior Lecturer</h3></a>
      <a href="/jobs/apply">Apply</a>`
    const loose = extractHtmlJobs(html, 'https://uni.example/jobs/search', { jobPathPrefix: '/jobs' })
    expect(loose.length).toBe(3)
    const strict = extractHtmlJobs(html, 'https://uni.example/jobs/search', { jobPathPrefix: '/jobs', jobSlugPattern: '\\d{3,}' })
    expect(strict.map((j) => j.title)).toEqual(['Postdoctoral Research Fellow', 'Senior Lecturer'])
  })

  it('does not swallow HTML-escaped JSON into a Workday site name', () => {
    const blob = 'x &quot;https://qiagen.wd502.myworkdayjobs.com/QIAGEN&quot;,&quot;ShowFlatDescendants&quot;:false'
    const [fp] = findAtsFingerprints(blob)
    expect(fp.method).toBe('workday')
    expect(fp.config).toMatchObject({ host: 'qiagen.wd502.myworkdayjobs.com', tenant: 'qiagen', site: 'QIAGEN' })
  })
})
