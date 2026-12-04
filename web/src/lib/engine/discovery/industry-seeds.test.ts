import { describe, expect, it } from 'vitest'
import { isIndustry } from '../industry'
import { industrySeeds } from './industry-seeds'

describe('industry seeds', () => {
  const seeds = industrySeeds()

  it('lists each domain once, so one company is never queued twice', () => {
    const domains = seeds.map((s) => s.domain.toLowerCase())
    const dupes = domains.filter((d, i) => domains.indexOf(d) !== i)
    expect(dupes).toEqual([])
  })

  it('uses real industries and plain hostnames', () => {
    for (const s of seeds) {
      expect(isIndustry(s.industry), s.name).toBe(true)
      expect(s.domain, s.name).toMatch(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)
    }
  })

  it('covers every part of the world, not just the US, UK and Europe', () => {
    const outside = seeds.filter((s) => s.region === 'other')
    // Asia, Oceania, Canada, Latin America, the Middle East and Africa each have employers in the list.
    for (const domain of ['grab.com', 'shopee.com', 'razorpay.com', 'mercari.com', 'toss.im', 'canva.com', 'shopify.com', 'mercadolibre.com', 'aramco.com', 'safaricom.co.ke']) {
      expect(outside.some((s) => s.domain === domain), domain).toBe(true)
    }
    expect(outside.length).toBeGreaterThan(400)
  })
})
