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

  it('names Hong Kong and Macau employers in every kind of industry, since few of them sit on the job-board ATSs', () => {
    const hk = seeds.filter((s) => /\.(hk|mo)$|\.com\.hk$|\.edu\.hk$|\.org\.hk$|\.gov\.hk$/.test(s.domain) || ['hangseng.com', 'bochk.com', 'hku.hk', 'ust.hk', 'shkp.com', 'swireproperties.com', 'galaxyentertainment.com'].includes(s.domain))
    // Counted by domain, so it misses HK employers on a .com; the list itself is longer.
    expect(hk.length).toBeGreaterThan(40)
    for (const industry of ['financial_services', 'insurance', 'real_estate_construction', 'education', 'healthcare_providers', 'telecom', 'hospitality_travel', 'transportation_logistics']) {
      expect(hk.some((s) => s.industry === industry), industry).toBe(true)
    }
  })
})

describe('seed boards', () => {
  const seedDomains = new Set(industrySeeds().map((s) => s.domain))

  it('belong to employers on the seed list, at a url an adapter reads', async () => {
    const { seedBoardRecipes } = await import('./seed-boards')
    const { SEED_BOARDS } = await import('./industry-seeds')
    const recipes = seedBoardRecipes()
    // A board URL no adapter recognises would be dropped without a word, so every entry has to come out as a recipe.
    expect(recipes).toHaveLength(Object.keys(SEED_BOARDS).length)
    for (const [domain] of recipes) expect(seedDomains.has(domain), domain).toBe(true)
  })

  it('reads AIA and HKEX from Workday and Hang Lung from SuccessFactors, without touching their own sites', async () => {
    const { seedBoardRecipes } = await import('./seed-boards')
    const byDomain = new Map(seedBoardRecipes())
    expect(byDomain.get('aia.com')).toMatchObject({ method: 'workday', config: { host: 'aia.wd3.myworkdayjobs.com', tenant: 'aia', site: 'External' } })
    expect(byDomain.get('hkex.com.hk')).toMatchObject({ method: 'workday', config: { site: 'HKEXCareerPage' } })
    expect(byDomain.get('hkbu.edu.hk')?.method).toBe('oracle')
    expect(byDomain.get('hanglung.com')).toMatchObject({ method: 'successfactors', config: { listPath: '/go/All-Jobs/9154401/' } })
  })

  it('goes out with the seed, so a new employer starts with its board', async () => {
    const { fetchIndustrySeeds } = await import('./sources')
    const aia = fetchIndustrySeeds().find((c) => c.domain === 'aia.com')
    expect(aia?.hint).toMatchObject({ method: 'workday' })
  })
})
