import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const politeFetch = vi.fn()
vi.mock('./polite', () => ({ politeFetch: (...args: unknown[]) => politeFetch(...args) }))

import { ScrapeError } from '../errors'
import { validateJobs } from '../validate'
import { findAtsFingerprints, recipeFromFingerprint } from './fingerprint'
import { describeGreen, fetchGreen, greenJobUrl, parseGreenCompany, parseGreenJob, parseGreenUrl } from './green'
import { describeWantedly, fetchWantedly, parseWantedlyCompany, parseWantedlyJob, parseWantedlyUrl, wantedlyJobId } from './wantedly'

const fixture = (name: string) => readFileSync(join(__dirname, '..', '__fixtures__', name), 'utf8')
const page = (body: string, url: string, status = 200) => ({ status, body, url, contentType: 'text/html' })

beforeEach(() => {
  politeFetch.mockReset()
})

describe('green (green-japan.com)', () => {
  it('parses a real company page into valid jobs', () => {
    const { name, jobs } = parseGreenCompany(fixture('green-company.html'))
    expect(name).toBe('株式会社エンジニアのミカタ')
    const { valid, invalid } = validateJobs(jobs)
    expect(invalid).toEqual([])
    expect(valid).toHaveLength(3)

    const [first] = valid
    expect(first.externalId).toBe('301989')
    expect(first.url).toBe('https://www.green-japan.com/company/10892/job/301989')
    expect(first.title).toBe('《勤務地：関東》モバイルアプリ開発エンジニア（Objective−C）')
    expect(first.salaryMin).toBe(4_800_000)
    expect(first.salaryMax).toBe(15_000_000)
    expect(first.salaryCurrency).toBe('JPY')
    expect(first.location).toBe('東京都, 神奈川県, 千葉県, 埼玉県, 愛知県, 大阪府, 兵庫県, 京都府, 福岡県')
    expect(first.countryCodes).toEqual(['JP'])
    expect(first.department).toMatch(/エンジニア/)
    expect(first.description).toBeNull()
    // remoteWorkingFlg=true means remote work is possible, not fully remote.
    expect(first.workplace).toBe('hybrid')
    expect(valid[1].workplace).toBe('unknown')
  })

  it('treats a 0 salary as unlisted and reads fully-remote wording', () => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: { pageProps: { client: { id: 5, fullName: 'X' }, clientJobOffers: [{ id: 9, name: 'フルリモート Webエンジニア', minSalary: 0, maxSalary: 0, areaNames: [], jobTypes: [], remoteWorkingFlg: false }] } },
    })}</script>`
    const [job] = parseGreenCompany(html).jobs
    expect(job.salaryMin).toBeNull()
    expect(job.salaryCurrency).toBeNull()
    expect(job.location).toBeNull()
    expect(job.workplace).toBe('remote')
  })

  it('refuses a page without job data instead of reporting zero jobs', () => {
    expect(() => parseGreenCompany('<html><body>maintenance</body></html>')).toThrowError(/no job data/)
    expect(() => parseGreenCompany('<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{}}}</script>')).toThrowError(ScrapeError)
  })

  it('parses a real job page into a plain-text description', () => {
    const detail = parseGreenJob(fixture('green-job.html'))
    expect(detail).not.toBeNull()
    expect(detail!.description).toMatch(/^仕事内容\n■ポジションについて/)
    expect(detail!.description).toMatch(/応募条件\n■必須スキル/)
    expect(detail!.description).not.toMatch(/\r/)
    expect(detail!.location).toBe('東京都')
    expect(detail!.employmentType).toBe('Full-time')
    expect(detail!.countryCode).toBe('JP')
    expect(detail!.workplace).toBe('hybrid')
    expect(parseGreenJob('<html></html>')).toBeNull()
  })

  it('parses company and job URLs, and nothing else on the host', () => {
    expect(parseGreenUrl('https://www.green-japan.com/company/32')).toEqual({ companyId: '32', jobId: null })
    expect(parseGreenUrl('https://www.green-japan.com/company/32/job/327638?x=1')).toEqual({ companyId: '32', jobId: '327638' })
    expect(parseGreenUrl('https://www.green-japan.com/jobs/industry_h/100')).toBeNull()
    expect(parseGreenUrl('https://www.green-japan.com/search?keyword=x')).toBeNull()
    expect(parseGreenUrl('https://www.green-japan.com/job/9122')).toBeNull()
    expect(parseGreenUrl('https://example.com/company/32')).toBeNull()
    expect(greenJobUrl('32', '1')).toBe('https://www.green-japan.com/company/32/job/1')
  })

  it('fetchGreen reads one page, reports it complete, and snapshots the parsed jobs', async () => {
    politeFetch.mockResolvedValue(page(fixture('green-company.html'), 'https://www.green-japan.com/company/10892'))
    const res = await fetchGreen('10892')
    expect(politeFetch.mock.calls[0][0]).toBe('https://www.green-japan.com/company/10892')
    expect(res.jobs).toHaveLength(3)
    expect(res.complete).toBe(true)
    expect(res.snapshotType).toBe('json')
    expect(JSON.parse(res.snapshot).name).toBe('株式会社エンジニアのミカタ')
  })

  it('fetchGreen maps 404 to a config error, passes through robots refusals, and rejects non-numeric ids', async () => {
    politeFetch.mockRejectedValueOnce(new ScrapeError('http_4xx', 'HTTP 404', { status: 404 }))
    await expect(fetchGreen('99999999')).rejects.toMatchObject({ errorClass: 'config', status: 404 })
    politeFetch.mockRejectedValueOnce(new ScrapeError('config', 'robots.txt disallows /company/646'))
    await expect(fetchGreen('646')).rejects.toThrowError(/robots/)
    await expect(fetchGreen('abc')).rejects.toMatchObject({ errorClass: 'config' })
  })

  it('describeGreen fetches the job page for the URL given', async () => {
    politeFetch.mockResolvedValue(page(fixture('green-job.html'), 'https://www.green-japan.com/company/32/job/327638'))
    const detail = await describeGreen('https://www.green-japan.com/company/32/job/327638')
    expect(politeFetch.mock.calls[0][0]).toBe('https://www.green-japan.com/company/32/job/327638')
    expect(detail?.description).toMatch(/仕事内容/)
    await expect(describeGreen('https://www.green-japan.com/company/32')).rejects.toMatchObject({ errorClass: 'config' })
  })
})

describe('wantedly (wantedly.com)', () => {
  it('parses a real company page: jobs only, meetups skipped, complete', () => {
    const { company, jobs, complete } = parseWantedlyCompany(fixture('wantedly-company.html'))
    expect(company).toMatchObject({ slug: 'wantedly', name: 'Wantedly, Inc.', website: 'https://wantedlyinc.com', country: 'japan', projectCount: 4 })
    expect(complete).toBe(true)
    const { valid, invalid } = validateJobs(jobs)
    expect(invalid).toEqual([])
    // 4 projects on the page, one of them a meetup event.
    expect(valid.map((j) => j.externalId)).toEqual(['2650432', '2638541', '2644932'])

    const [first] = valid
    expect(first.url).toBe('https://www.wantedly.com/projects/2650432')
    expect(first.title).toBe('グロース上場企業の幅広い経理業務と経理DXに一緒に取り組む経理メンバー募集')
    expect(first.department).toBe('経理担当者')
    expect(first.location).toBe('東京都渋谷区恵比寿四丁目20番3号')
    expect(first.countryCodes).toEqual(['JP'])
    expect(first.postedAt).toBe('2026-12-02T07:26:11.057Z')
    expect(first.description).toBeNull()
    expect(first.salaryMin).toBeNull()
    expect(first.workplace).toBe('unknown')
  })

  it('is incomplete when the page lists fewer projects than the company says it has', () => {
    const html = fixture('wantedly-company.html').replace('"project_count":4', '"project_count":40')
    expect(parseWantedlyCompany(html).complete).toBe(false)
  })

  it('maps hiring types, online locations and a missing location from the company', () => {
    const data = {
      body: {
        company: { company_name: 'acme', name: 'Acme', short_location: '東京都', country: 'japan', project_count: 2 },
        projects: [
          { id: 1, title: 'Backend engineer wanted', category: 'normal', location: 'オンライン', hiring_type_and_labels: [{ value: 'internship' }], published_at: '2026-12-01T00:00:00+09:00' },
          { id: 2, title: 'Designer wanted', category: 'normal', location: null, hiring_type_and_labels: [{ value: 'mid_career' }] },
        ],
      },
    }
    const html = `<script type="application/json" id="ssr-app-data">${JSON.stringify(data)}</script>`
    const [a, b] = parseWantedlyCompany(html).jobs
    expect(a).toMatchObject({ workplace: 'remote', employmentType: 'Internship', location: 'オンライン' })
    expect(b).toMatchObject({ location: '東京都', employmentType: null, workplace: 'unknown' })
  })

  it('refuses pages that are not company pages (e.g. the home page an unknown slug redirects to)', () => {
    expect(() => parseWantedlyCompany('<html><body>home</body></html>')).toThrowError(ScrapeError)
  })

  it('parses a real job page: full description sections, employment type, location', () => {
    const detail = parseWantedlyJob(fixture('wantedly-job.html'), '2650432')
    expect(detail).not.toBeNull()
    expect(detail!.description).toMatch(/^なにをやっているのか\n❙ “究極の適材適所/)
    expect(detail!.description).toMatch(/なぜやるのか\n/)
    expect(detail!.description).toMatch(/どうやっているのか\n/)
    expect(detail!.description).toMatch(/こんなことやります\n■募集背景/)
    expect(detail!.employmentType).toBe('Full-time')
    expect(detail!.countryCode).toBe('JP')
    expect(detail!.location).toBe('東京都渋谷区恵比寿四丁目20番3号 恵比寿ガーデンプレイスタワー5階')
    expect(parseWantedlyJob(fixture('wantedly-job.html'), '999')).toBeNull()
  })

  it('parses company and job URLs, and nothing else on the host', () => {
    expect(parseWantedlyUrl('https://www.wantedly.com/companies/wantedly')).toEqual({ slug: 'wantedly' })
    expect(parseWantedlyUrl('https://www.wantedly.com/companies/Micoworks/projects?page=2')).toEqual({ slug: 'Micoworks' })
    expect(parseWantedlyUrl('https://sg.wantedly.com/companies/acme_inc/about')).toEqual({ slug: 'acme_inc' })
    expect(parseWantedlyUrl('https://www.wantedly.com/projects/2650432')).toBeNull()
    expect(parseWantedlyUrl('https://www.wantedly.com/users/123')).toBeNull()
    expect(parseWantedlyUrl('https://www.wantedly.com/companies')).toBeNull()
    expect(parseWantedlyUrl('https://evil.example/companies/wantedly')).toBeNull()
    expect(wantedlyJobId('https://www.wantedly.com/projects/2650432')).toBe('2650432')
    expect(wantedlyJobId('https://www.wantedly.com/companies/wantedly')).toBeNull()
  })

  it('fetchWantedly reads /companies/{slug}/projects once and snapshots name and jobs', async () => {
    politeFetch.mockResolvedValue(page(fixture('wantedly-company.html'), 'https://www.wantedly.com/companies/wantedly/projects'))
    const res = await fetchWantedly('wantedly')
    expect(politeFetch.mock.calls[0][0]).toBe('https://www.wantedly.com/companies/wantedly/projects')
    expect(res.jobs).toHaveLength(3)
    expect(res.complete).toBe(true)
    expect(JSON.parse(res.snapshot)).toMatchObject({ name: 'Wantedly, Inc.', website: 'https://wantedlyinc.com' })
  })

  it('fetchWantedly treats the redirect to the home page as "company not found"', async () => {
    politeFetch.mockResolvedValue(page('<html>home</html>', 'https://www.wantedly.com/'))
    await expect(fetchWantedly('no-such-company')).rejects.toMatchObject({ errorClass: 'config', status: 404 })
    await expect(fetchWantedly('bad slug/../x')).rejects.toMatchObject({ errorClass: 'config' })
  })

  it('describeWantedly fetches the project page', async () => {
    politeFetch.mockResolvedValue(page(fixture('wantedly-job.html'), 'https://www.wantedly.com/projects/2650432'))
    const detail = await describeWantedly('https://www.wantedly.com/projects/2650432?utm_source=x')
    expect(politeFetch.mock.calls[0][0]).toBe('https://www.wantedly.com/projects/2650432')
    expect(detail?.description).toMatch(/こんなことやります/)
    await expect(describeWantedly('https://www.wantedly.com/companies/wantedly')).rejects.toMatchObject({ errorClass: 'config' })
  })
})

describe('fingerprints for local boards', () => {
  const found = (text: string) => findAtsFingerprints(text).map((f) => `${f.method}:${f.slug}`)

  it('finds Wantedly and Green company pages in links', () => {
    expect(
      found(`<a href="https://www.wantedly.com/companies/wantedly">x</a>
             <a href="https://www.wantedly.com/companies/acme_inc/projects">x</a>
             <a href="https://sg.wantedly.com/companies/sgco/about">x</a>
             <a href="https://www.green-japan.com/company/32">x</a>
             <a href="https://www.green-japan.com/company/10892/job/301989">x</a>`),
    ).toEqual(['wantedly:wantedly', 'wantedly:acme_inc', 'wantedly:sgco', 'green:32', 'green:10892'])
  })

  it('resolves to a recipe keyed by slug / numeric id', () => {
    const [fp] = findAtsFingerprints('https://www.green-japan.com/company/32/job/327638')
    expect(recipeFromFingerprint(fp)).toEqual({ method: 'green', atsSlug: '32', config: {} })
    const [wl] = findAtsFingerprints('https://www.wantedly.com/companies/Micoworks')
    expect(recipeFromFingerprint(wl)).toEqual({ method: 'wantedly', atsSlug: 'Micoworks', config: {} })
  })

  it('ignores non-company URLs on the same hosts and look-alike domains', () => {
    expect(
      found(`https://www.wantedly.com/projects/2650432
             https://www.wantedly.com/users/12345
             https://www.wantedly.com/
             https://www.wantedly.com/companies
             https://www.wantedly.com/about/list
             https://wantedly.com.evil.example/companies/x
             https://www.green-japan.com/
             https://www.green-japan.com/search?keyword=a
             https://www.green-japan.com/job/9122
             https://www.green-japan.com/jobs/industry_h/100
             https://www.green-japan.com/company/abc
             https://www.green-japan.com/company/
             https://notgreen-japan.com/company/5`),
    ).toEqual([])
  })
})
