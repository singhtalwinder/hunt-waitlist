import { describe, expect, it } from 'vitest'
import { alertFooter } from './alert'
import { clueFor, leaks, payLabel, pickCards, reasonsFor, renderMatchTeaser, type TeaserItem } from './teaser'

const NOW = new Date('2026-12-01T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 864e5)

const item = (over: Partial<TeaserItem> = {}): TeaserItem => ({
  companyId: '11111111-1111-4111-8111-111111111111',
  company: 'Plug Technologies',
  domain: 'plugtech.com',
  title: 'Director, Marketplace Operations',
  score: 88,
  verdict: 'strong',
  seniority: 'director',
  family: 'operations',
  industry: 'manufacturing_industrial',
  workplace: 'onsite',
  city: 'Los Angeles',
  salary: { min: 157000, max: 184000, currency: 'USD' },
  why: 'You are well-suited to lead end-to-end marketplace operations at Plug, given your deep expertise.',
  strengths: ['Scaled complex marketplace platforms and high-volume operations at Deliveroo', 'Built operating models and automation without proportional headcount growth'],
  likelihood: 'high',
  since: daysAgo(3),
  sinceIsPosted: true,
  ...over,
})

const UNSUB = 'https://example.com/unsub'
const render = (items: TeaserItem[], extra: { total?: number; strong?: number } = {}) =>
  renderMatchTeaser({
    name: 'Priya Nair',
    items,
    total: extra.total ?? items.length,
    strong: extra.strong ?? items.length,
    footer: alertFooter(UNSUB),
    unsubscribe: UNSUB,
    now: NOW,
  })

describe('leaks', () => {
  it('catches the company by name, by a distinctive word of it, or by its website', () => {
    const i = item()
    expect(leaks('marketplace operations at Plug', i)).toBe(true)
    expect(leaks('a role at Plug Technologies', i)).toBe(true)
    expect(leaks('as seen on plugtech.com', i)).toBe(true) // the website's name counts too
    expect(leaks('they work with Plugtech', i)).toBe(true)
  })
  it('catches the job title, but not the shared words in it', () => {
    const i = item()
    expect(leaks('You would be the Director, Marketplace Operations here', i)).toBe(true)
    expect(leaks('Director-level experience running marketplace operations', i)).toBe(false)
  })
  it('does not treat generic company words as the name', () => {
    expect(leaks('Led technologies teams at scale', item())).toBe(false)
  })
})

describe('reasonsFor', () => {
  it('drops the model summary when it names the company and falls back to the strengths', () => {
    const r = reasonsFor(item())
    expect(r).toHaveLength(2)
    expect(r.join(' ')).not.toMatch(/\bPlug\b/)
  })
  it('skips reasons already used on another card', () => {
    const a = item()
    const used = reasonsFor(a)
    const b = item({ strengths: [a.strengths[0], 'Ran customer support organisations across several channels'], why: '' })
    expect(reasonsFor(b, used)).toEqual(['Ran customer support organisations across several channels'])
  })
  it('returns nothing rather than leak when every line names the company', () => {
    expect(reasonsFor(item({ strengths: ['Great fit for Plug', 'Plug Technologies loves you'], why: 'Plug it in' }))).toEqual([])
  })
})

describe('clueFor', () => {
  it('describes the role without the title or company', () => {
    const c = clueFor(item())
    expect(c.title).toBe('Director-level operations role')
    expect(c.company).toBe('A manufacturing company')
    expect(c.details).toEqual(['Los Angeles', 'Onsite', '$157k to $184k'])
  })
  it('handles missing level, industry and pay', () => {
    const c = clueFor(item({ title: 'Marketplace analyst', seniority: null, industry: null, salary: { min: null, max: null, currency: null }, workplace: 'remote' }))
    expect(c.title).toBe('An operations role')
    expect(c.company).toBe('A company you may know')
    expect(c.details).toEqual(['Remote'])
  })
  it('does not call an unclassified role "other"', () => {
    expect(clueFor(item({ family: 'other' })).title).toBe('Director-level operations role')
    expect(clueFor(item({ title: 'Open Application', family: 'other', seniority: null })).title).toBe('A role')
  })
  it('reads the title when the job row was never enriched', () => {
    expect(clueFor(item({ seniority: null, family: null })).title).toBe('Director-level operations role')
    expect(clueFor(item({ title: 'AI Product Manager', seniority: null, family: null })).title).toBe('An AI role')
    expect(clueFor(item({ title: 'Staff Machine Learning Engineer', seniority: null, family: 'ml_ai' })).title).toBe('Staff-level AI role')
  })
  it('formats pay by currency and collapses a single figure', () => {
    expect(payLabel({ min: 90000, max: 90000, currency: 'GBP' })).toBe('£90k')
    expect(payLabel({ min: null, max: 120000, currency: 'EUR' })).toBe('€120k')
    expect(payLabel({ min: null, max: null, currency: 'USD' })).toBeNull()
  })
})

describe('renderMatchTeaser', () => {
  it('never names the company, its website or the job title, in html or text', () => {
    const { html, text, subject } = render([item()])
    for (const out of [html, text, subject]) {
      expect(out).not.toMatch(/plug/i)
      expect(out).not.toContain('Marketplace Operations')
    }
  })

  it('leads with the count and the best pay in the subject', () => {
    const { subject, html } = render([item(), item({ score: 80, salary: { min: 190000, max: 290000, currency: 'USD' } })], { total: 24, strong: 6 })
    expect(subject).toBe('A 88 match, plus 23 more. One pays up to $290k')
    expect(html).toContain('24 new roles fit you.')
    expect(html).toContain('6 are strong fits.')
    expect(html).toContain('22 more roles are waiting for you')
  })

  it('falls back to a guessing-game subject when no pay is known', () => {
    const { subject } = render([item({ salary: { min: null, max: null, currency: null } })], { total: 5 })
    expect(subject).toBe("5 new matches. Can you guess who's hiring?")
  })

  it('shows at most three cards, with an inline blurred logo per company', () => {
    const items = [1, 2, 3, 4].map((n) => item({ companyId: `${n}${n}111111-1111-4111-8111-111111111111`, score: 90 - n }))
    const { html } = render(items, { total: 9 })
    expect(html.match(/cid:wash-/g)).toHaveLength(3)
    expect(html).toContain('cid:hunt-mark')
    expect(html).not.toContain('/email/wash/')
    expect(html).not.toContain('/api/email/wash/')
    expect(html).toContain('6 more roles are waiting')
  })

  it('shows how long ago a role was posted only when that is recent', () => {
    expect(render([item({ since: daysAgo(3) })]).html).toContain('Posted 3 days ago')
    expect(render([item({ since: daysAgo(27) })]).html).not.toContain('Posted')
    expect(render([item({ since: daysAgo(2), sinceIsPosted: false })]).html).toContain('Found 2 days ago')
  })

  it('uses singular wording for one match', () => {
    const { html } = render([item()], { total: 1, strong: 1 })
    expect(html).toContain('1 new role fits you.')
    expect(html).toContain('1 is a strong fit.')
    expect(html).not.toContain('waiting for you')
  })

  it('carries the twice-a-day footer and escapes anything that came from a listing', () => {
    const { html, text } = render([item({ strengths: ['Saved <script>x</script> & more'], why: '' })])
    expect(html).toContain('9am and 6pm your time')
    expect(html).toContain(`href="${UNSUB}"`)
    expect(html).toContain('Unsubscribe')
    expect(text).toContain(`Unsubscribe: ${UNSUB}`)
    expect(html).not.toContain('<script>')
    expect(html).toContain('&amp; more')
  })
})

describe('pickCards', () => {
  const co = (n: number) => `${n}${n}111111-1111-4111-8111-111111111111`

  it('never shows two cards that read the same', () => {
    // Same employer, same role, two cities: with the company and title hidden these are one card twice.
    const a = item({ companyId: co(1), title: 'Operations Director', score: 90 })
    const b = item({ companyId: co(1), title: 'Operations Director (Austin)', score: 89 })
    const c = item({ companyId: co(2), title: 'Head of Growth', family: 'marketing', industry: 'retail_ecommerce', score: 80 })
    expect(pickCards([a, b, c])).toEqual([a, c])
  })

  it('prefers different companies, keeps best-first order, and takes another role at a company only if it reads differently', () => {
    const a = item({ companyId: co(1), score: 95 })
    const a2 = item({ companyId: co(1), title: 'Head of Product', family: 'product', score: 94 })
    const b = item({ companyId: co(2), family: 'marketing', score: 90 })
    const d = item({ companyId: co(3), family: 'finance', score: 85 })
    expect(pickCards([a, a2, b, d])).toEqual([a, b, d])
    expect(pickCards([a, a2, b])).toEqual([a, a2, b])
  })
})
