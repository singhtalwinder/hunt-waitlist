import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const httpFetch = vi.fn()
vi.mock('../http', () => ({ httpFetch: (...args: unknown[]) => httpFetch(...args) }))

import { assertRobotsAllows, clearPoliteCaches, pacedByHost, parseRobots, robotsAllows } from './polite'

const fixture = (name: string) => readFileSync(join(__dirname, '..', '__fixtures__', name), 'utf8')

describe('robots.txt parsing (real robots.txt files, 2026-12-04)', () => {
  const green = parseRobots(fixture('green-robots.txt'))
  const wantedly = parseRobots(fixture('wantedly-robots.txt'))

  it('green: allows company and job pages, refuses the paths it disallows', () => {
    expect(robotsAllows(green, '/company/32')).toBe(true)
    expect(robotsAllows(green, '/company/32/job/327638')).toBe(true)
    expect(robotsAllows(green, '/sitemap/jobs.xml')).toBe(true)
    expect(robotsAllows(green, '/api/v2/jobs')).toBe(false)
    expect(robotsAllows(green, '/search?keyword=x')).toBe(false)
    expect(robotsAllows(green, '/client/anything')).toBe(false)
  })

  it('green: individually disallowed company ids use "$" so only that exact page is blocked', () => {
    expect(robotsAllows(green, '/company/646')).toBe(false)
    expect(robotsAllows(green, '/company/6460')).toBe(true)
    expect(robotsAllows(green, '/company/646/job/1')).toBe(true)
  })

  it('green: rules for other crawlers (GPTBot, Baiduspider) do not apply to us', () => {
    expect(robotsAllows(green, '/')).toBe(true)
    expect(green.some((r) => r.pattern === '/' && !r.allow)).toBe(false)
  })

  it('wantedly: company and project pages are allowed; account and enterprise paths are not', () => {
    expect(robotsAllows(wantedly, '/companies/wantedly/projects')).toBe(true)
    expect(robotsAllows(wantedly, '/projects/2650432')).toBe(true)
    expect(robotsAllows(wantedly, '/sitemaps/sitemap.xml.gz')).toBe(true)
    expect(robotsAllows(wantedly, '/enterprise/x')).toBe(false)
    expect(robotsAllows(wantedly, '/users/123/edit')).toBe(false)
    expect(robotsAllows(wantedly, '/projects/1/show_supplement.js')).toBe(false)
  })

  it('prefers a HuntBot group over *, and the longest matching rule (Allow wins ties)', () => {
    const rules = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: HuntBot\nDisallow: /private\nAllow: /private/open\n')
    expect(robotsAllows(rules, '/jobs')).toBe(true)
    expect(robotsAllows(rules, '/private/x')).toBe(false)
    expect(robotsAllows(rules, '/private/open')).toBe(true)
    expect(robotsAllows(parseRobots('User-agent: *\nDisallow: /a\nAllow: /a\n'), '/a')).toBe(true)
    expect(robotsAllows(parseRobots('User-agent: *\nDisallow:\n'), '/anything')).toBe(true)
  })
})

describe('assertRobotsAllows', () => {
  beforeEach(() => {
    httpFetch.mockReset()
    clearPoliteCaches()
  })

  it('reads robots.txt once per host and refuses disallowed paths with a config error', async () => {
    httpFetch.mockResolvedValue({ status: 200, body: fixture('green-robots.txt'), url: 'https://www.green-japan.com/robots.txt', contentType: 'text/plain' })
    await expect(assertRobotsAllows('https://www.green-japan.com/company/32')).resolves.toBeUndefined()
    await expect(assertRobotsAllows('https://www.green-japan.com/company/646')).rejects.toMatchObject({ errorClass: 'config' })
    expect(httpFetch).toHaveBeenCalledTimes(1)
  })

  it('treats a missing robots.txt as allow-all, and an unreadable one (403, HTML) as blocked', async () => {
    httpFetch.mockResolvedValueOnce({ status: 404, body: 'nope', url: '', contentType: '' })
    await expect(assertRobotsAllows('https://a.example/x')).resolves.toBeUndefined()
    httpFetch.mockResolvedValueOnce({ status: 403, body: '<html>Access Denied</html>', url: '', contentType: '' })
    await expect(assertRobotsAllows('https://b.example/x')).rejects.toMatchObject({ errorClass: 'blocked' })
    httpFetch.mockResolvedValueOnce({ status: 200, body: '<!DOCTYPE html><html>Just a moment...</html>', url: '', contentType: 'text/html' })
    await expect(assertRobotsAllows('https://c.example/x')).rejects.toMatchObject({ errorClass: 'blocked' })
    httpFetch.mockResolvedValueOnce({ status: 503, body: '', url: '', contentType: '' })
    await expect(assertRobotsAllows('https://d.example/x')).rejects.toMatchObject({ errorClass: 'http_5xx' })
  })
})

describe('pacedByHost', () => {
  it('runs calls for one host one at a time, with a gap', async () => {
    clearPoliteCaches()
    const starts: number[] = []
    const run = () => pacedByHost('t.example', 30, async () => void starts.push(Date.now()))
    await Promise.all([run(), run(), run()])
    expect(starts).toHaveLength(3)
    expect(starts[1] - starts[0]).toBeGreaterThanOrEqual(25)
    expect(starts[2] - starts[1]).toBeGreaterThanOrEqual(25)
  })
})
