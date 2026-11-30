import { describe, expect, it } from 'vitest'
import { timeAgo } from '@/components/marketing/relative-time'
import { LOGO_DOMAINS, logoFor } from './brands'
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
