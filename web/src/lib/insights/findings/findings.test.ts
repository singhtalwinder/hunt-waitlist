import { describe, expect, it } from 'vitest'
import { makeContext, makeFriction, makeStats } from '../fixtures'
import { employerName, NumberBag } from '../format'
import { rank } from '../rank'
import { allFindings } from './index'

const errors: [string, unknown][] = []
const find = (ctx = makeContext()) => allFindings(ctx, (m, e) => errors.push([m, e]))

describe('NumberBag', () => {
  it('accepts figures it produced and rejects others', () => {
    const bag = new NumberBag()
    const n = bag.int('n', 74888)
    expect(() => bag.check(`${n} roles`)).not.toThrow()
    expect(() => bag.check('74,889 roles')).toThrow(/Untraceable/)
    expect(() => bag.check('no figures here')).not.toThrow()
  })

  it('formats signed changes', () => {
    const bag = new NumberBag()
    expect(bag.pts('a', 0.0071)).toBe('+0.7 pts')
    expect(bag.pts('b', -0.012)).toBe('−1.2 pts')
    expect(bag.change('c', -0.123)).toBe('down 12%')
    expect(bag.times('d', 3.14)).toBe('3.1x')
  })
})

describe('employerName', () => {
  it('keeps names that match the domain and replaces slogans', () => {
    expect(employerName('Dominos', 'dominos.com')).toBe('Dominos')
    expect(employerName('Ritz-Carlton', 'ritzcarlton.com')).toBe('Ritz-Carlton')
    expect(employerName('Grocery Delivery Near You', 'albertsons.com')).toBe('Albertsons')
    expect(employerName('Connect with a Chase recruiter today', 'jpmorganchase.com')).toBe('Jpmorganchase')
    expect(employerName('Acme', null)).toBe('Acme')
  })
})

describe('findings', () => {
  it('builds findings without an untraceable figure', () => {
    errors.length = 0
    const out = find()
    expect(errors).toEqual([])
    expect(out.length).toBeGreaterThan(15)
    for (const f of out) {
      expect(f.headline.length).toBeGreaterThan(20)
      expect(f.headline).not.toMatch(/undefined|NaN|null/)
      expect(f.sample).toBeGreaterThan(0)
    }
    const ids = out.map((f) => f.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('compares like-for-like, not the whole period with the whole baseline', () => {
    const ctx = makeContext({ cur: makeStats(1), prev: makeStats(0.1), cohortCur: makeStats(1), cohortPrev: makeStats(0.94) })
    const volume = find(ctx).find((f) => f.id === 'volume')!
    // cohort change is +6%; the whole-period ratio would be +900%
    expect(volume.headline).toMatch(/up 6%/)
    expect(volume.headline).not.toMatch(/900/)
  })

  it('does not compare when the baseline is empty', () => {
    const ctx = makeContext({ cohortPrev: { ...makeStats(1), total: 0 } })
    const volume = find(ctx).find((f) => f.id === 'volume')!
    expect(volume.headline).not.toMatch(/up|down/)
  })

  it('drops pay findings below the minimum sample', () => {
    const base = makeStats(1)
    const thin = { ...base, salary: { ...base.salary, n: 6 } }
    expect(find(makeContext({ cur: thin })).filter((f) => f.topic === 'pay')).toEqual([])
  })

  it('ignores titles posted by one employer', () => {
    const f = find().find((x) => x.id === 'titles-top')!
    expect(f.headline).not.toMatch(/self storage/i)
    expect(JSON.stringify(f.chart)).not.toMatch(/self storage/i)
  })

  it('finds an emerging title and a rising skill', () => {
    const out = find()
    expect(out.some((f) => f.id.startsWith('title-rising:forward deployed'))).toBe(true)
    expect(out.some((f) => f.id.startsWith('skill-rising:python'))).toBe(true)
  })

  it('finds a hiring surge that needs a base to compare with', () => {
    expect(find().some((f) => f.id === 'company-surge:c2')).toBe(true)
    const none = makeContext({ cohortPrev: { ...makeStats(0.94), top_companies: [] } })
    expect(find(none).some((f) => f.id.startsWith('company-surge'))).toBe(false)
  })

  it('uses neutral wording for friction', () => {
    const friction = find().filter((f) => f.topic === 'friction')
    expect(friction.length).toBeGreaterThanOrEqual(3)
    const text = friction.map((f) => `${f.headline} ${f.detail ?? ''}`).join(' ')
    expect(text).not.toMatch(/\bhired\b|\bfilled\b|can'?t hire|struggl|layoff|desperate/i)
    expect(text).toMatch(/listed/)
  })

  it('omits friction when there is no friction data', () => {
    expect(find(makeContext({ friction: null })).filter((f) => f.topic === 'friction')).toEqual([])
    const quiet = { ...makeFriction(), stock: { n: 10, over30: 1, over60: 0, over90: 0, p50_days: 3 }, flow: { posted: 5, relisted: 0, by_family: [] }, events: { reopened: 0, date_changed: 0, title_changed: 0, pay_added: 0, pay_changed: 0, taken_down: 0 }, by_family: [] }
    expect(find(makeContext({ friction: quiet })).filter((f) => f.topic === 'friction')).toEqual([])
  })

  it('never quotes a share from fewer than the minimum roles', () => {
    const tiny = { ...makeStats(0.0005) }
    expect(find(makeContext({ cur: tiny, cohortCur: tiny, cohortPrev: tiny })).length).toBeLessThan(5)
  })
})

describe('country scope', () => {
  it('says where the figures apply', () => {
    const volume = find().find((f) => f.id === 'volume')!
    expect(volume.headline).toMatch(/in the US in week 49/)
  })

  it('drops country comparisons when scoped to one country', () => {
    const scoped = find().map((f) => f.id)
    expect(scoped.some((id) => id.startsWith('country-') || id.startsWith('pay-country'))).toBe(false)
    const world = find(makeContext({ country: null, place: '', when: 'in week 49' })).map((f) => f.id)
    expect(world.some((id) => id.startsWith('country-'))).toBe(true)
    expect(world.some((id) => id.startsWith('pay-country'))).toBe(true)
  })
})

describe('rank', () => {
  it('prefers higher scores and caps a topic', () => {
    const out = find()
    const picked = rank(out, { limit: 6, perTopic: 2 })
    expect(picked).toHaveLength(6)
    const byTopic = new Map<string, number>()
    for (const f of picked) byTopic.set(f.topic, (byTopic.get(f.topic) ?? 0) + 1)
    expect(Math.max(...byTopic.values())).toBeLessThanOrEqual(2)
  })

  it('marks down a finding used in a recent report', () => {
    const out = find()
    const first = rank(out, { limit: 1 })[0]
    const again = rank(out, { limit: 1, recent: new Map([[first.id, 1]]) })[0]
    expect(again.id).not.toBe(first.id)
  })

  it('restricts to a theme but falls back when the theme is empty', () => {
    const out = find()
    expect(rank(out, { limit: 3, topics: ['pay'] }).every((f) => f.topic === 'pay')).toBe(true)
    expect(rank(out, { limit: 1, topics: ['places'].concat([]) as never }).length).toBe(1)
    expect(rank(out.filter((f) => f.topic !== 'pay'), { limit: 2, topics: ['pay'] })).toHaveLength(2)
  })
})

describe('framing', () => {
  it('says whose postings every headline counts', () => {
    const out = find()
    for (const f of out.filter((x) => x.topic !== 'friction' || /new roles/.test(x.headline))) {
      expect(f.headline, f.id).toMatch(/on Hunt/)
    }
  })

  it('gives every finding a hedged implication without a figure in it', () => {
    const out = find()
    const without = out.filter((f) => !f.implication).map((f) => f.id)
    expect(without).toEqual([])
    for (const f of out) {
      expect(f.implication, f.id).not.toMatch(/\d/)
      expect(f.implication, f.id).not.toMatch(/\b(hired|filled|can't hire|layoffs?)\b/i)
    }
  })

  it('does not call a high-turnover leader growth', () => {
    const out = find()
    const leaders = out.find((f) => f.id === 'family-leaders')!
    expect(leaders.implication).toMatch(/Postings are not the same as net new jobs|more openings can also mean more turnover/)
  })
})

