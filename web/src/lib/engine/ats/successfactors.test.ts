import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findAtsFingerprints, recipeFromFingerprint } from './fingerprint'
import { parseSuccessFactorsPage, parseSuccessFactorsUrl, successFactorsConfigFrom, successFactorsPageUrl } from './successfactors'
import { validateJobs } from '../validate'

// The first rows of https://careers.hanglung.com/go/All-Jobs/9154401/ (47 jobs, 25 a page).
const html = readFileSync(join(__dirname, '..', '__fixtures__', 'successfactors-go.html'), 'utf8')

describe('SuccessFactors Career Site Builder', () => {
  const page = parseSuccessFactorsPage(html, 'https://careers.hanglung.com')
  const jobs = validateJobs(page.jobs).valid

  it('reads every row of the list, with the job page url and its numeric id', () => {
    expect(jobs).toHaveLength(3)
    expect(jobs[0]).toMatchObject({
      externalId: '1445876733',
      url: 'https://careers.hanglung.com/job/Customer-Service-Ambassador-1/1445876733/',
      title: 'Customer Service Ambassador 1',
    })
  })

  it('reads the total the page announces, so the other pages are walked', () => {
    expect(page.total).toBe(47)
  })

  it('has no location column here, so the place text of the other cells stands in', () => {
    // Hang Lung's "Headquarters / Project" column is where the city is; the location parser reads Hong Kong out of it.
    expect(jobs[0].location).toBe('Headquarters - Hong Kong; Property Management Services')
  })

  it('reads a column by its header: Location is the location and Department the department', () => {
    const table = `
      <span class="paginationLabel">Results <b>1 – 25</b> of <b>2,300</b></span>
      <table><thead><tr>
        <th id="hdrTitle"><a>Job Title</a></th><th id="hdrLocation"><a>Location</a></th>
        <th id="hdrDepartment"><a>Department</a></th><th id="hdrDate"><a>Date posted</a></th></tr></thead>
      <tbody><tr class="data-row">
        <td class="colTitle" headers="hdrTitle"><a class="jobTitle-link" href="/job/Relationship-Manager/1234567/">Relationship Manager</a></td>
        <td headers="hdrLocation"> Hong Kong, HK </td>
        <td headers="hdrDepartment">Private Banking</td>
        <td headers="hdrDate">Dec 1, 2026</td></tr></tbody></table>`
    const parsed = parseSuccessFactorsPage(table, 'https://careers.example.com')
    expect(parsed.total).toBe(2300)
    expect(parsed.jobs[0]).toMatchObject({ title: 'Relationship Manager', location: 'Hong Kong, HK', department: 'Private Banking', externalId: '1234567' })
    expect(String(parsed.jobs[0].postedAt)).toMatch(/^2026-12-0[12]/)
  })

  it('skips a row with no title link rather than inventing a job', () => {
    expect(parseSuccessFactorsPage('<table><tbody><tr class="data-row"><td>nothing</td></tr></tbody></table>', 'https://x.com').jobs).toEqual([])
  })
})

describe('SuccessFactors URLs', () => {
  it('takes the site and list page from a category link, whichever page of it was linked', () => {
    expect(parseSuccessFactorsUrl('https://careers.hanglung.com/go/All-Jobs/9154401/25/?q=&sortColumn=referencedate')).toEqual({
      origin: 'https://careers.hanglung.com',
      listPath: '/go/All-Jobs/9154401/',
    })
    expect(parseSuccessFactorsUrl('https://careers.kerryprops.com.cn/search?locale=en_US')).toEqual({ origin: 'https://careers.kerryprops.com.cn', listPath: '/search/' })
  })

  it('ignores the vendor portal, other paths and non-web links', () => {
    expect(parseSuccessFactorsUrl('https://career10.successfactors.com/career?company=hysancorpo')).toBeNull()
    expect(parseSuccessFactorsUrl('https://careers.acme.com/about')).toBeNull()
    expect(parseSuccessFactorsUrl('ftp://careers.acme.com/go/All/1/')).toBeNull()
    expect(parseSuccessFactorsUrl('not a url')).toBeNull()
  })

  it('pages by start row: a path segment for /go/ lists, a query for /search/', () => {
    const go = { origin: 'https://careers.hanglung.com', listPath: '/go/All-Jobs/9154401/' }
    expect(successFactorsPageUrl(go, 0)).toBe('https://careers.hanglung.com/go/All-Jobs/9154401/?q=&sortColumn=referencedate&sortDirection=desc')
    expect(successFactorsPageUrl(go, 25)).toBe('https://careers.hanglung.com/go/All-Jobs/9154401/25/?q=&sortColumn=referencedate&sortDirection=desc')
    const search = { origin: 'https://careers.acme.com', listPath: '/search/' }
    expect(successFactorsPageUrl(search, 50)).toBe('https://careers.acme.com/search/?q=&sortColumn=referencedate&sortDirection=desc&startrow=50')
  })

  it('needs an origin and list path, from the recipe or its url', () => {
    expect(successFactorsConfigFrom({ origin: 'https://a.com', listPath: '/search/' })).toEqual({ origin: 'https://a.com', listPath: '/search/' })
    expect(successFactorsConfigFrom({}, 'https://careers.hanglung.com/go/All-Jobs/9154401/')).toMatchObject({ listPath: '/go/All-Jobs/9154401/' })
    expect(() => successFactorsConfigFrom({})).toThrow(/origin and a list path/)
  })
})

describe('SuccessFactors detection', () => {
  it('finds a site from its category link and builds a recipe that reads that list', () => {
    const [fp] = findAtsFingerprints('<a href="https://careers.hanglung.com/go/All-Jobs/9154401/">Jobs</a>')
    expect(fp).toMatchObject({ method: 'successfactors', slug: 'careers.hanglung.com' })
    expect(recipeFromFingerprint(fp)).toEqual({
      method: 'successfactors',
      atsSlug: 'careers.hanglung.com',
      url: 'https://careers.hanglung.com/go/All-Jobs/9154401/',
      config: { origin: 'https://careers.hanglung.com', listPath: '/go/All-Jobs/9154401/' },
    })
  })

  it('falls back to the search page when only a job link names the site', () => {
    const [fp] = findAtsFingerprints('see https://jobs.acme.com/job/Analyst-Hong-Kong/1187654321/ for details')
    expect(fp).toMatchObject({ method: 'successfactors', slug: 'jobs.acme.com', url: 'https://jobs.acme.com/search/' })
  })

  it('does not take the vendor portal or a Workday job link for a Career Site Builder site', () => {
    expect(findAtsFingerprints('https://career10.successfactors.com/career?company=hysancorpo').filter((f) => f.method === 'successfactors')).toEqual([])
    expect(findAtsFingerprints('https://aia.wd3.myworkdayjobs.com/External/job/Hong-Kong/Analyst_JR-1').filter((f) => f.method === 'successfactors')).toEqual([])
  })
})
