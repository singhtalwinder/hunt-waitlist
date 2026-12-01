import { describe, expect, it } from 'vitest'
import {
  MAX_POST_ROLES,
  MIN_POST_ROLES,
  composeDrafts,
  composePost,
  composeUrl,
  headline,
  jobTweetEmail,
  postLength,
  roleLine,
  type PostRole,
  type Segment,
} from './job-tweet'

const role = (i: number, extra: Partial<PostRole> = {}): PostRole => ({
  title: `Role ${i}`,
  company: `Company ${i}`,
  where: 'Remote',
  salary: null,
  ...extra,
})
const roles = (n: number) => Array.from({ length: n }, (_, i) => role(i))
const seg = (over: Partial<Segment> = {}): Segment => ({ kind: 'all', label: '', roles: roles(12), count: 40, approximate: false, ...over })
const bullets = (text: string) => text.split('\n').filter((l) => l.startsWith('• '))

describe('postLength', () => {
  it('counts a hunt.careers link as 23 characters and emoji as two', () => {
    expect(postLength('hunt.careers')).toBe(23)
    expect(postLength('👇')).toBe(2)
    expect(postLength('go 👉 hunt.careers')).toBe(3 + 2 + 1 + 23)
    expect(postLength('開発')).toBe(4)
  })
})

describe('roleLine', () => {
  it('shows title, company, place and salary', () => {
    expect(roleLine(role(1, { title: 'Product Designer', company: 'Linear', where: 'London', salary: '£80k–£100k' }))).toBe(
      '• Product Designer, Linear (London) · £80k–£100k',
    )
  })
  it('omits place and salary when unknown', () => {
    expect(roleLine(role(1, { where: '', salary: null }))).toBe('• Role 1, Company 1')
  })
  it('collapses newlines and clips very long titles', () => {
    expect(roleLine(role(1, { title: 'Chef\n\n  de Partie' }))).toContain('• Chef de Partie,')
    expect(roleLine(role(1, { title: 'x'.repeat(200) }))).toContain('…')
  })
})

describe('headline', () => {
  it('opens with a siren and names Hunt and the last hour in every kind', () => {
    for (const s of [seg(), seg({ kind: 'country', label: 'Germany' }), seg({ kind: 'state', label: 'Texas' }), seg({ kind: 'industry', label: 'Fintech' })]) {
      const h = headline(s, 41)
      expect(h.startsWith('🚨 41 ')).toBe(true)
      expect(h).toContain('Hunt')
      expect(h).toContain('in the last hour')
    }
  })
  it('says "the" where a country name needs it', () => {
    expect(headline(seg({ kind: 'country', label: 'United States' }), 5)).toContain('in the United States listed')
    expect(headline(seg({ kind: 'country', label: 'United Kingdom' }), 5)).toContain('in the United Kingdom listed')
    expect(headline(seg({ kind: 'country', label: 'Germany' }), 5)).toContain('in Germany listed')
  })
  it('names the segment', () => {
    expect(headline(seg({ kind: 'country', label: 'Germany' }), 5)).toBe('🚨 5 new roles in Germany listed on Hunt in the last hour 👇')
    expect(headline(seg({ kind: 'state', label: 'Texas' }), 5)).toContain('in Texas')
    expect(headline(seg({ kind: 'industry', label: 'Healthcare' }), 5)).toBe('🚨 5 new Healthcare roles listed on Hunt in the last hour 👇')
  })
  it('marks a lower bound with a plus and formats thousands', () => {
    expect(headline(seg({ approximate: true }), 1234)).toContain('1,234+')
  })
})

describe('composePost', () => {
  it('lists ten roles, with plain bullets and the hunt.careers call to action last', () => {
    const text = composePost(seg(), 0)!
    expect(bullets(text)).toHaveLength(MAX_POST_ROLES)
    expect(text).not.toContain('🟠')
    expect(text.endsWith('👉 hunt.careers')).toBe(true)
  })
  it('shows salaries on the roles that have one', () => {
    const text = composePost(seg({ roles: [role(0, { salary: '$120k–$150k' }), ...roles(8).slice(1)] }), 0)!
    expect(text).toContain('• Role 0, Company 0 (Remote) · $120k–$150k')
  })
  it('lists fewer than ten when that is all there is, down to the minimum', () => {
    expect(bullets(composePost(seg({ roles: roles(7) }), 0)!)).toHaveLength(7)
    expect(composePost(seg({ roles: roles(MIN_POST_ROLES - 1) }), 0)).toBeNull()
  })
  it('never claims fewer new roles than it lists', () => {
    expect(composePost(seg({ count: 2 }), 0)).toContain(`${MAX_POST_ROLES} new roles`)
  })
  it('rotates the closing line', () => {
    const ends = [0, 1, 2, 3].map((i) => composePost(seg(), i)!.split('\n').pop())
    expect(new Set(ends.slice(0, 3)).size).toBe(3)
    expect(ends[3]).toBe(ends[0])
  })
  it('skips blank titles and companies', () => {
    expect(composePost(seg({ roles: [...roles(5), role(9, { title: '  ' })] }), 0)).not.toContain('Role 9')
  })
})

describe('composeDrafts and email', () => {
  const segments = [seg(), seg({ kind: 'country', label: 'Germany' }), seg({ kind: 'industry', label: 'Healthcare', roles: roles(3) })]

  it('keeps segments with enough roles and drops the rest', () => {
    const drafts = composeDrafts(segments, Date.parse('2026-12-01T14:00:00Z'))
    expect(drafts.map((d) => d.kind)).toEqual(['all', 'country'])
  })

  it('puts every draft and its compose link in the email', () => {
    const drafts = composeDrafts(segments, 0)
    const e = jobTweetEmail(drafts, { slotLabel: '14:00 UTC', totalNew: 875 })
    expect(e.subject).toBe('2 post drafts ready: 875 new roles (14:00 UTC)')
    expect(e.html.match(/https:\/\/x\.com\/intent\/post\?text=/g)).toHaveLength(2)
    expect(e.html).toContain('Country: Germany')
    for (const d of drafts) expect(e.text).toContain(composeUrl(d.text))
  })
})
