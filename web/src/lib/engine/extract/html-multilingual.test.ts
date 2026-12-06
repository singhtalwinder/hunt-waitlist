import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as cheerio from 'cheerio'
import { describe, expect, it } from 'vitest'
import { extractHtmlJobs, jobListPrefixes } from './html'

const fixture = (name: string) => readFileSync(join(__dirname, '..', '__fixtures__', name), 'utf8')

/** A page whose only content is a list of `<a>` links: [href, text]. */
const page = (links: [string, string][]) => `<html><body>${links.map(([href, text]) => `<a href="${href}">${text}</a>`).join('\n')}</body></html>`

describe('a careers list in a language the title words do not cover', () => {
  const html = fixture('hrmos-list.html')
  const url = 'https://hrmos.co/pages/mj-makita/jobs'

  it('reads every posting of a Japanese list, not the one whose title happens to hold "AI"', () => {
    const jobs = extractHtmlJobs(html, url)
    expect(jobs).toHaveLength(6)
    expect(jobs.map((j) => j.url)).toContain('https://hrmos.co/pages/mj-makita/jobs/26_03')
    expect(jobs[0].title).toBe('【財務部】経理×メーカーの安定基盤/国内トップブランドの財務キャリアを磨く')
  })

  it('leaves out the list page itself and the company link', () => {
    const urls = extractHtmlJobs(html, url).map((j) => j.url)
    expect(urls).not.toContain('https://hrmos.co/pages/mj-makita/jobs')
    expect(urls).not.toContain('https://hrmos.co/pages/mj-makita')
  })

  it('finds the prefix the postings sit under', () => {
    expect([...jobListPrefixes(cheerio.load(html), url)]).toEqual(['/pages/mj-makita/jobs'])
  })
})

describe('job lists by their address, in any language', () => {
  it('reads Vietnamese, Chinese and Korean titles under a path word in the same language', () => {
    const vi = extractHtmlJobs(
      page([1, 2, 3, 4].map((n) => [`/tuyen-dung/nhan-vien-kinh-doanh-${n}`, `Nhân viên kinh doanh khu vực ${n}`] as [string, string])),
      'https://acme.vn/tuyen-dung',
    )
    expect(vi).toHaveLength(4)
    const zh = extractHtmlJobs(
      page([101, 102, 103, 104, 105].map((n) => [`/招聘/${n}`, `高级运营经理（岗位${n}）`] as [string, string])),
      'https://acme.cn/',
    )
    expect(zh).toHaveLength(5)
    const ko = extractHtmlJobs(
      page([11, 12, 13, 14].map((n) => [`/채용/공고-${n}`, `백엔드 개발자 모집 ${n}`] as [string, string])),
      'https://acme.kr/',
    )
    expect(ko).toHaveLength(4)
  })

  it('still reads English lists the old way, and an English title anywhere', () => {
    const jobs = extractHtmlJobs(page([['/jobs/senior-engineer-1', 'Senior Engineer'], ['/jobs/designer-2', 'Product Designer']]), 'https://acme.com/jobs')
    expect(jobs).toHaveLength(2)
  })
})

describe('what is not a job list', () => {
  it('ignores a menu of sections: plain words under the careers path', () => {
    const jobs = extractHtmlJobs(
      page(['benefits', 'culture', 'students', 'locations', 'values'].map((s) => [`/careers/${s}`, `ご紹介 ${s}`] as [string, string])),
      'https://acme.co.jp/careers',
    )
    expect(jobs).toHaveLength(0)
  })

  it('ignores three or fewer postings in a non-English language: too few to tell from a menu', () => {
    const jobs = extractHtmlJobs(page([1, 2, 3].map((n) => [`/求人/${n}`, `営業担当者 募集${n}`] as [string, string])), 'https://acme.co.jp/')
    expect(jobs).toHaveLength(0)
  })

  it('ignores a path word that is not about jobs, however many links share it', () => {
    const jobs = extractHtmlJobs(page([1, 2, 3, 4, 5].map((n) => [`/news/2026-12-0${n}`, `お知らせ ${n}`] as [string, string])), 'https://acme.co.jp/')
    expect(jobs).toHaveLength(0)
  })

  it('does not take page numbers or buttons for postings', () => {
    const jobs = extractHtmlJobs(
      page([...['2', '3', '4', '5'].map((n) => [`/jobs/page/${n}`, n] as [string, string]), ['/jobs/search-1', 'もっと見る'], ['/jobs/search-2', '応募する']]),
      'https://acme.co.jp/jobs',
    )
    expect(jobs).toHaveLength(0)
  })

  it('ignores a list of section pages with hyphenated names under the careers path', () => {
    const jobs = extractHtmlJobs(
      page([
        ['/careers/our-locations', 'Locations'],
        ['/careers/diversity-inclusion', 'Diversity & Inclusion'],
        ['/careers/students-graduates', 'Students & Graduates'],
        ['/careers/benefits-perks', 'Benefits and perks'],
        ['/careers/working-here', 'Working here'],
      ]),
      'https://acme.com/careers',
    )
    expect(jobs).toHaveLength(0)
  })

  it('ignores news items listed under a careers path: their addresses start with the date', () => {
    const jobs = extractHtmlJobs(
      page(['20231025_216412', '20221028_202810', '20220726_183709', '2022-07-26-results', '20220726_183718'].map((s) => [`/careers/list/${s}.shtml`, `海尔智家的新闻 ${s}`] as [string, string])),
      'https://acme.cn/careers/',
    )
    expect(jobs).toHaveLength(0)
  })

  it('ignores commercial "offres" and "ofertas", which are offers rather than jobs', () => {
    const jobs = extractHtmlJobs(
      page(['sejours-danse', 'sejours-equitation', 'circuits-velos', 'tous-multiactivites'].map((s) => [`/offres/${s}`, `Séjours ${s}`] as [string, string])),
      'https://acme.fr/',
    )
    expect(jobs).toHaveLength(0)
  })

  it('reads a list of German postings whose titles hold no word from the English list', () => {
    const jobs = extractHtmlJobs(
      page(['oberarzt-nephrologie-m-w-d', 'facharzt-notfallklinik-m-w-d', 'facharzt-neurochirurgie-m-w-d', 'oberarzt-geriatrie-m-w-d'].map((s) => [`/karriere/${s}`, `Oberarzt (m/w/d) ${s.split('-')[1]}`] as [string, string])),
      'https://klinik.de/karriere',
    )
    expect(jobs).toHaveLength(4)
  })

  it('needs more than a two-word slug with no id to call links postings: that is also what a section menu looks like', () => {
    const jobs = extractHtmlJobs(
      page(['oberarzt-nephrologie', 'facharzt-notfallklinik', 'facharzt-neurochirurgie', 'oberarzt-geriatrie'].map((s) => [`/karriere/${s}`, `Stelle ${s}`] as [string, string])),
      'https://klinik.de/karriere',
    )
    expect(jobs).toHaveLength(0)
  })

  it('ignores postings on a path word that names a different section, even in a list', () => {
    const jobs = extractHtmlJobs(page([1, 2, 3, 4].map((n) => [`/blog/jobs/post-${n}`, `採用ブログ 第${n}回のお知らせ`] as [string, string])), 'https://acme.co.jp/')
    expect(jobs).toHaveLength(0)
  })
})
