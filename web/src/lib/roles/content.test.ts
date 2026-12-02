import { describe, expect, it } from 'vitest'
import { ROLE_FAMILIES } from '@/lib/engine/classify'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ROLE_GUIDES, rolePageHref } from './content'

const postSlugs = new Set(
  readdirSync(join(process.cwd(), 'content/blog'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.replace(/\.md$/, '')),
)

describe('role guides', () => {
  it('have unique slugs and distinct families', () => {
    expect(new Set(ROLE_GUIDES.map((g) => g.slug)).size).toBe(ROLE_GUIDES.length)
    expect(new Set(ROLE_GUIDES.map((g) => g.family)).size).toBe(ROLE_GUIDES.length)
  })

  it('maps classified families to their public jobs page', () => {
    expect(rolePageHref('engineering')).toBe('/jobs/software-engineer')
    expect(rolePageHref('ml_ai')).toBe('/jobs/machine-learning-ai')
    expect(rolePageHref('healthcare')).toBe('/jobs/healthcare')
    expect(rolePageHref('skilled_trades')).toBe('/jobs/skilled-trades')
    expect(rolePageHref(null)).toBeNull()
    expect(rolePageHref('other')).toBeNull()
  })

  it('covers every classified family except other', () => {
    const covered = new Set(ROLE_GUIDES.map((g) => g.family))
    for (const family of ROLE_FAMILIES.filter((f) => f !== 'other')) {
      expect(covered.has(family)).toBe(true)
    }
  })

  for (const g of ROLE_GUIDES) {
    describe(g.slug, () => {
      it('uses a valid role family and url-safe slug', () => {
        expect(ROLE_FAMILIES).toContain(g.family)
        expect(g.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      })
      it('has enough unique content', () => {
        expect(g.seoTitle.length).toBeLessThanOrEqual(70)
        expect(g.description.length).toBeGreaterThanOrEqual(80)
        expect(g.description.length).toBeLessThanOrEqual(170)
        expect(g.lookFor.length).toBeGreaterThanOrEqual(3)
        expect(g.sameTitle.items.length).toBe(3)
        expect(g.fitSignals.length).toBeGreaterThanOrEqual(3)
        expect(g.mismatches.length).toBeGreaterThanOrEqual(3)
        expect(g.faqs.length).toBeGreaterThanOrEqual(3)
      })
      it('links only to existing posts', () => {
        expect(g.relatedPosts.length).toBeGreaterThan(0)
        for (const s of g.relatedPosts) expect(postSlugs.has(s)).toBe(true)
      })
    })
  }
})
