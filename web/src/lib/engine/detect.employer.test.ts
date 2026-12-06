import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CareersSurface } from './discovery/careers'
import { employerEvidence, jsonLdEmployerNames } from './extract/jsonld'

/** A careers page on `origin` whose JSON-LD carries one JobPosting per entry of `employers` (a null entry names none). */
function careersPage(origin: string, employers: (string | null)[]): string {
  const postings = employers.map((org, i) => ({
    '@type': 'JobPosting',
    title: `Role ${i + 1}`,
    url: `${origin}/careers/role-${i + 1}`,
    description: '<p>Do the work</p>',
    datePosted: '2026-12-01',
    ...(org ? { hiringOrganization: { '@type': 'Organization', name: org } } : {}),
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: 'Hong Kong', addressCountry: 'HK' } },
  }))
  return `<html><head><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': postings })}</script></head><body>Careers</body></html>`
}

let current: CareersSurface
vi.mock('./discovery/careers', async (orig) => ({
  ...(await orig<typeof import('./discovery/careers')>()),
  discoverCareersSurface: vi.fn(async () => current),
  expandWithSitemap: vi.fn(async () => undefined),
  tryFetch: vi.fn(async () => null),
}))
vi.mock('@/lib/ai/models', async (orig) => ({ ...(await orig<typeof import('@/lib/ai/models')>()), aiConfigured: () => false }))

import { detectSource } from './detect'

function surfaceFor(origin: string, page: string): CareersSurface {
  const url = `${origin}/careers`
  return {
    origin,
    home: { url: origin, body: '<html><a href="/careers">Careers</a></html>' } as never,
    fetched: [{ url, body: page } as never],
    pages: [],
    sitemap: null,
    jobPathHint: null,
    notes: [],
  }
}

beforeEach(() => {
  current = surfaceFor('https://acme.com.hk', careersPage('https://acme.com.hk', ['Acme Hong Kong Ltd', 'Acme Hong Kong Ltd', 'Acme Hong Kong Ltd']))
})

describe('employerEvidence', () => {
  const company = { name: 'Acme', domain: 'acme.com.hk' }

  it('is own when the postings name the company, however the legal name is written', () => {
    expect(employerEvidence(['Acme Hong Kong Limited', 'ACME', 'Acme (HK) Ltd'], company)).toBe('own')
    expect(employerEvidence(['Acme Holdings', 'Someone Else'], company)).toBe('own')
  })

  it('is board when many different employers are named and none is the company', () => {
    expect(employerEvidence(['Aaa Ltd', 'Bbb Ltd', 'Ccc Ltd', 'Ddd Ltd', 'Eee Ltd', 'Fff Ltd', 'Acme'], company)).toBe('board')
  })

  it('does not call a few brand names a board, nor an unnamed or unmatched list own', () => {
    expect(employerEvidence([], company)).toBe('unknown')
    expect(employerEvidence(['Brand One', 'Brand Two', 'Brand Three'], company)).toBe('unknown')
    expect(employerEvidence(['Aaa Ltd', 'Bbb Ltd', 'Ccc Ltd', 'Ddd Ltd', 'Eee Ltd'], company)).toBe('unknown')
  })

  it('reads names in any script', () => {
    expect(employerEvidence(['株式会社マキタ', '株式会社マキタ'], { name: '株式会社マキタ', domain: 'makita.co.jp' })).toBe('own')
  })
})

describe('jsonLdEmployerNames', () => {
  it('reads the employer of each posting, as an object, a string or a list', () => {
    const html = `<script type="application/ld+json">${JSON.stringify([
      { '@type': 'JobPosting', title: 'A', hiringOrganization: { name: 'Acme' } },
      { '@type': 'JobPosting', title: 'B', hiringOrganization: 'Beta' },
      { '@type': 'JobPosting', title: 'C', hiringOrganization: [{ name: 'Gamma' }] },
      { '@type': 'JobPosting', title: 'D' },
    ])}</script>`
    expect(jsonLdEmployerNames(html)).toEqual(['Acme', 'Beta', 'Gamma'])
  })
})

describe('JSON-LD on the careers page', () => {
  it('is confirmed without a person when it is on the company site and names the company', async () => {
    const report = await detectSource({ name: 'Acme', domain: 'acme.com.hk' }, { allowSlugProbe: false })
    expect(report.detection).toMatchObject({ recipe: { method: 'jsonld' }, confidence: 0.9, jobsFound: 3 })
    expect(report.detection?.evidence).toContain('naming this company')
    expect(report.notEmployer).toBeUndefined()
  })

  it('stays a guess when the postings name nobody', async () => {
    current = surfaceFor('https://acme.com.hk', careersPage('https://acme.com.hk', [null, null, null]))
    const report = await detectSource({ name: 'Acme', domain: 'acme.com.hk' }, { allowSlugProbe: false })
    expect(report.detection).toMatchObject({ recipe: { method: 'jsonld' }, confidence: 0.8 })
  })

  it('stays a guess when the postings name a different company', async () => {
    current = surfaceFor('https://acme.com.hk', careersPage('https://acme.com.hk', ['Other Group', 'Other Group']))
    const report = await detectSource({ name: 'Acme', domain: 'acme.com.hk' }, { allowSlugProbe: false })
    expect(report.detection?.confidence).toBe(0.8)
  })

  it('marks a job board, whose postings name a dozen other employers, and offers no source for it', async () => {
    const names = Array.from({ length: 12 }, (_, i) => `Employer ${String.fromCharCode(97 + i)}${i} Group`)
    current = surfaceFor('https://hkboard.hk', careersPage('https://hkboard.hk', names))
    const report = await detectSource({ name: 'Hkboard', domain: 'hkboard.hk' }, { allowSlugProbe: false })
    expect(report.detection).toBeNull()
    expect(report.notEmployer).toContain('12 postings')
    expect(report.attempts.join('\n')).toContain('a job board')
  })
})
