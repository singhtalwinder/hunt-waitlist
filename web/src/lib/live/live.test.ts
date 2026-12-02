import { describe, expect, it } from 'vitest'
import { timeAgo } from '@/components/marketing/relative-time'
import { LOGO_DOMAINS, logoFor } from './brands'
import { logoIsCrisp } from './logo-quality'
import {
  LATEST_ROLES,
  excludeCompanies,
  takeLatestRoles,
  type LatestCompany,
  type LatestJob,
} from './latest-roles'
import { isRecruitmentFirm } from './recruiters'
import { seededRandom, shuffled, tileWeight, treemap } from './treemap'

describe('timeAgo', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()
  it('formats minutes, hours and days', () => {
    expect(timeAgo(ago(20_000), now)).toBe('just now')
    expect(timeAgo(ago(5 * 60_000), now)).toBe('5 min ago')
    expect(timeAgo(ago(60 * 60_000), now)).toBe('1 hour ago')
    expect(timeAgo(ago(5 * 3600_000), now)).toBe('5 hours ago')
    expect(timeAgo(ago(2 * 86_400_000), now)).toBe('2 days ago')
  })
  it('never goes negative for future timestamps', () => {
    expect(timeAgo(ago(-60_000), now)).toBe('just now')
  })
})

describe('logo helpers', () => {
  it('has unique, lowercase bare domains', () => {
    expect(new Set(LOGO_DOMAINS).size).toBe(LOGO_DOMAINS.length)
    for (const d of LOGO_DOMAINS) expect(d).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
  })
  it('prefers a stored logo and otherwise builds a favicon url', () => {
    expect(logoFor('stripe.com', 'https://cdn.example/logo.png')).toBe('https://cdn.example/logo.png')
    expect(logoFor('stripe.com')).toContain('domain=stripe.com')
  })
})

describe('logoIsCrisp', () => {
  it('rejects tiny favicons that would be stretched at the slot size', () => {
    expect(logoIsCrisp(16, 16, 36, 'https://www.google.com/s2/favicons?domain=acme.com&sz=128')).toBe(false)
    expect(logoIsCrisp(32, 32, 36, 'https://cdn.example/logo.png')).toBe(false)
    expect(logoIsCrisp(32, 32, 56, 'https://cdn.example/logo.png')).toBe(false)
    expect(logoIsCrisp(48, 48, 36, 'https://cdn.example/logo.png')).toBe(false)
    expect(logoIsCrisp(48, 48, 56, 'https://cdn.example/logo.png')).toBe(false)
  })
  it('keeps images at least 64px and as large as the slot, and any svg', () => {
    expect(logoIsCrisp(64, 64, 56, 'https://cdn.example/logo.png')).toBe(true)
    expect(logoIsCrisp(128, 128, 36, 'https://cdn.example/logo.png')).toBe(true)
    expect(logoIsCrisp(80, 80, 36, 'https://cdn.example/logo.png')).toBe(true)
    expect(logoIsCrisp(48, 120, 56, 'https://cdn.example/logo.svg?v=1')).toBe(true)
  })
  it('rejects unloaded or empty images', () => {
    expect(logoIsCrisp(0, 0, 36, 'https://cdn.example/logo.png')).toBe(false)
  })
})

describe('isRecruitmentFirm', () => {
  const firm = (name: string, domain: string) => isRecruitmentFirm({ name, domain })
  it('catches obvious names and domains', () => {
    expect(firm('Acme Recruitment', 'acme.com')).toBe(true)
    expect(firm('Northwind Staffing Group', 'northwind.com')).toBe(true)
    expect(firm('Trinity Park Talent', 'trinityparktalent.com')).toBe(true)
    expect(firm('Litmus', 'litmushiring.com')).toBe(true)
    expect(firm('Jobs for Humanity', 'jobsforhumanity.com')).toBe(true)
  })
  it('catches curated firms whose names give nothing away', () => {
    expect(firm('Raydar', 'raydarmanagement.com')).toBe(true)
    expect(firm('Lifted Solutions', 'www.LiftedSolutions.com')).toBe(true)
    expect(firm('Instawork', 'instawork.com')).toBe(true)
  })
  it('leaves real employers alone', () => {
    for (const [name, domain] of [['Stripe', 'stripe.com'], ['OpenAI', 'openai.com'], ['Databricks', 'databricks.com'], ['Linear', 'linear.app']]) {
      expect(firm(name, domain)).toBe(false)
    }
  })
  it('never lets a popular logo-wall company through', () => {
    for (const d of LOGO_DOMAINS) expect(firm(d.split('.')[0], d)).toBe(false)
  })
})

describe('treemap', () => {
  const items = [500, 120, 60, 30, 12, 6, 3, 1].map((value, i) => ({ id: i, value }))
  it('tiles the whole box with areas proportional to value and no overlaps', () => {
    const rects = treemap(items, 1000, 400)
    expect(rects).toHaveLength(items.length)
    const total = items.reduce((s, i) => s + i.value, 0)
    let area = 0
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(-1e-6)
      expect(r.y).toBeGreaterThanOrEqual(-1e-6)
      expect(r.x + r.w).toBeLessThanOrEqual(1000 + 1e-6)
      expect(r.y + r.h).toBeLessThanOrEqual(400 + 1e-6)
      expect((r.w * r.h) / (1000 * 400)).toBeCloseTo(r.value / total, 6)
      area += r.w * r.h
    }
    expect(area).toBeCloseTo(1000 * 400, 3)
    for (const a of rects) {
      for (const b of rects) {
        if (a.id >= b.id) continue
        const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
        const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
        expect(overlapW > 1e-6 && overlapH > 1e-6).toBe(false)
      }
    }
  })
  it('handles empty and invalid input', () => {
    expect(treemap([], 100, 100)).toEqual([])
    expect(treemap([{ value: 0 }], 100, 100)).toEqual([])
    expect(treemap([{ value: 5 }], 0, 100)).toEqual([])
  })
})

describe('tileWeight', () => {
  it('grows with open roles, strictly, even for very large employers, and is floored', () => {
    expect(tileWeight(50)).toBeGreaterThan(tileWeight(10))
    expect(tileWeight(164)).toBeLessThan(tileWeight(588))
    expect(tileWeight(588)).toBeLessThan(tileWeight(637))
    expect(tileWeight(1)).toBe(tileWeight(6))
  })
  it('keeps the biggest tile within a sensible multiple of the smallest', () => {
    expect(tileWeight(100000) / tileWeight(1)).toBeLessThan(25)
    expect(tileWeight(640) / tileWeight(1)).toBeLessThan(12)
  })
})

describe('seeded shuffle', () => {
  it('is stable for a seed, differs across seeds, and keeps every item', () => {
    const list = Array.from({ length: 20 }, (_, i) => i)
    expect(shuffled(list, seededRandom(7))).toEqual(shuffled(list, seededRandom(7)))
    expect(shuffled(list, seededRandom(7))).not.toEqual(shuffled(list, seededRandom(8)))
    expect([...shuffled(list, seededRandom(7))].sort((a, b) => a - b)).toEqual(list)
  })
})

describe('takeLatestRoles', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
  const company = (id: string, name: string, domain: string): LatestCompany => ({
    id,
    name,
    domain,
    logo_url: null,
    status: 'active',
  })
  const job = (companyId: string, title: string, postedAgo: number, role_family: string | null = 'engineering'): LatestJob => ({
    title,
    locations: ['London'],
    countries: ['GB'],
    workplace: 'hybrid',
    posted_at: iso(postedAgo),
    first_seen_at: iso(60_000),
    company_id: companyId,
    role_family,
  })

  it('still fills 20 roles when one employer occupies the whole first page', () => {
    const byId = new Map<string, LatestCompany>([
      ['chase', company('chase', 'JPMorgan Chase', 'jpmorganchase.com')],
      ...Array.from({ length: LATEST_ROLES }, (_, i) => {
        const id = `c${i}`
        return [id, company(id, `Company ${i}`, `company${i}.com`)] as const
      }),
    ])
    const seen = new Set<string>()
    const page1 = Array.from({ length: 1000 }, (_, i) => job('chase', `Chase role ${i}`, 3600_000))
    const page2 = Array.from({ length: LATEST_ROLES }, (_, i) => job(`c${i}`, `Role ${i}`, 1800_000))

    const first = takeLatestRoles(page1, byId, now, LATEST_ROLES, seen)
    expect(first).toHaveLength(1)
    expect(first[0].domain).toBe('jpmorganchase.com')
    // Next fetch excludes company ids already seen, so page 2 is other employers only.
    expect(excludeCompanies(['chase'])).toBe('(chase)')
    const rest = takeLatestRoles(page2, byId, now, LATEST_ROLES - first.length, seen)
    expect(rest).toHaveLength(LATEST_ROLES - 1)
    expect(new Set([...first, ...rest].map((r) => r.domain)).size).toBe(LATEST_ROLES)
  })

  it('skips recruiters, stale postings and overlong titles', () => {
    const byId = new Map<string, LatestCompany>([
      ['jf', company('jf', 'Jobs for Humanity', 'jobsforhumanity.com')],
      ['old', company('old', 'Old Corp', 'old.com')],
      ['ok', company('ok', 'Ok Corp', 'ok.com')],
    ])
    const roles = takeLatestRoles(
      [
        job('jf', 'Recruiter role', 3600_000),
        job('old', 'Stale role', 25 * 3600_000),
        job('ok', 'x'.repeat(91), 3600_000),
        job('ok', 'Fresh role', 23 * 3600_000),
      ],
      byId,
      now,
      LATEST_ROLES,
      new Set(),
    )
    expect(roles.map((r) => r.domain)).toEqual(['ok.com'])
    expect(roles[0].title).toBe('Fresh role')
    expect(roles[0].href).toBe('/jobs/software-engineer')
  })

  it('links healthcare roles to the healthcare jobs page', () => {
    const byId = new Map([['ok', company('ok', 'Ok Corp', 'ok.com')]])
    const roles = takeLatestRoles([job('ok', 'Nurse', 3600_000, 'healthcare')], byId, now, 1, new Set())
    expect(roles[0].href).toBe('/jobs/healthcare')
  })

  it('omits a jobs-page href when the family and title have no guide', () => {
    const byId = new Map([['ok', company('ok', 'Ok Corp', 'ok.com')]])
    const roles = takeLatestRoles([job('ok', 'Chief of Miscellaneous', 3600_000, 'other')], byId, now, 1, new Set())
    expect(roles[0].href).toBeNull()
  })

  it('falls back to the title when the stored family has no page', () => {
    const byId = new Map([['ok', company('ok', 'Ok Corp', 'ok.com')]])
    const roles = takeLatestRoles([job('ok', 'Staff Software Engineer', 3600_000, null)], byId, now, 1, new Set())
    expect(roles[0].href).toBe('/jobs/software-engineer')
  })
})
