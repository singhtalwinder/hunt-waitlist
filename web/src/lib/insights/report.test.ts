import { describe, expect, it } from 'vitest'
import { fitPost, POST_LIMIT, LONG_POST_LIMIT } from './compose'
import { tableToCsv, toDataset } from './dataset'
import { buildRoleTrend, MIN_EVERGREEN_DAYS, type DailyRow } from './evergreen'
import { makeContext } from './fixtures'
import { baselineOf, periodOf, sampleScale, vsPhrase, whenPhrase, type InsightKind } from './periods'
import { rank, repeatPenalty } from './rank'
import { composeReport, FINDING_LIMIT } from './report'
import type { ReportRow } from './report-types'
import { reportJsonLd, reportMeta } from './seo'
import { postLength } from '@/lib/social/job-tweet'
import { ROLE_GUIDES } from '@/lib/roles/content'

const SITE = 'https://hunt.careers'

function ctxFor(kind: InsightKind, instant: string, country: string | null = 'US') {
  const period = periodOf(kind, new Date(instant))
  const place = country ? 'in the US' : ''
  return makeContext({ kind, period, baseline: baselineOf(period), scale: sampleScale(kind), country, place, when: whenPhrase(period, place), vs: vsPhrase(kind) })
}

describe('fitPost', () => {
  it('keeps whole sentences within the limit', () => {
    const text = 'First sentence is here. Second sentence is also here. ' + 'Third '.repeat(60) + 'ends.'
    const out = fitPost(text, 80)
    expect(postLength(out)).toBeLessThanOrEqual(80)
    expect(out.endsWith('.')).toBe(true)
    expect(out.startsWith('First sentence is here.')).toBe(true)
  })

  it('cuts one very long sentence at a word boundary', () => {
    const out = fitPost('word '.repeat(200).trim(), 60)
    expect(postLength(out)).toBeLessThanOrEqual(60)
    expect(out.endsWith('…')).toBe(true)
  })

  it('returns short text untouched', () => {
    expect(fitPost('Short.', 280)).toBe('Short.')
  })
})

describe('composeReport', () => {
  const kinds: [InsightKind, string][] = [
    ['daily', '2026-12-05T12:00:00Z'],
    ['weekly', '2026-12-02T12:00:00Z'],
    ['monthly', '2026-11-15T12:00:00Z'],
    ['quarterly', '2026-08-15T12:00:00Z'],
    ['yearly', '2025-06-15T12:00:00Z'],
  ]

  it.each(kinds)('builds a valid %s report from fixtures', (kind, instant) => {
    const { payload } = composeReport(ctxFor(kind, instant), { siteUrl: SITE, now: new Date('2026-12-06T00:00:00Z') })
    expect(payload.findings.length).toBeGreaterThan(0)
    expect(payload.findings.length).toBeLessThanOrEqual(FINDING_LIMIT[kind])
    expect(payload.cards[0].id).toBe(kind === 'daily' ? payload.findings[0].id : 'cover')
    expect(payload.title).toMatch(/US/)
    expect(payload.coverage.country).toBe('US')
    expect(postLength(payload.x.post)).toBeLessThanOrEqual(LONG_POST_LIMIT)
    for (const t of payload.x.thread) expect(postLength(t)).toBeLessThanOrEqual(POST_LIMIT)
    // Datasets only ship from monthly up, and never repeat a US-only country table.
    expect(Boolean(payload.dataset)).toBe(kind !== 'daily' && kind !== 'weekly')
    if (payload.dataset) expect(payload.dataset.map((t) => t.name)).not.toContain('countries')
    // A daily post has no page to link to; every other kind links to its report.
    expect(payload.x.post.includes('/insights/')).toBe(kind !== 'daily')
  })

  it('drops the countries table only when scoped', () => {
    const open = toDataset(ctxFor('monthly', '2026-11-15T12:00:00Z', null))
    expect(open.map((t) => t.name)).toContain('countries')
  })

  it('leaves out every figure it cannot trace', () => {
    // allFindings throws on an untraceable figure; composing every kind without error is the check.
    for (const [kind, instant] of kinds) expect(() => composeReport(ctxFor(kind, instant), { siteUrl: SITE })).not.toThrow()
  })
})

describe('dataset csv', () => {
  it('quotes commas, quotes and newlines', () => {
    const csv = tableToCsv({ name: 't', columns: ['a', 'b'], rows: [['x, y', 1], ['say "hi"', null], ['line\nbreak', 2]] })
    expect(csv).toBe('a,b\r\n"x, y",1\r\n"say ""hi""",\r\n"line\nbreak",2\r\n')
  })
})

describe('rank', () => {
  it('marks down what was used recently and fades out', () => {
    expect(repeatPenalty(undefined)).toBe(0)
    expect(repeatPenalty(1)).toBeGreaterThan(repeatPenalty(3))
    expect(repeatPenalty(3)).toBeGreaterThan(repeatPenalty(8))
    expect(repeatPenalty(9)).toBe(0)
  })

  it('prefers a fresh finding over a repeated one of similar score', () => {
    const { payload, candidates } = composeReport(ctxFor('weekly', '2026-12-02T12:00:00Z'), { siteUrl: SITE })
    const top = payload.findings[0].id
    const next = rank(candidates, { limit: 3, recent: new Map([[top, 1]]), perTopic: 2 })
    expect(next[0].id).not.toBe(top)
  })
})

describe('lead finding', () => {
  it.each([['weekly', '2026-12-02T12:00:00Z'], ['monthly', '2026-11-15T12:00:00Z']] as [InsightKind, string][])(
    'opens a %s report with what happened in the period, and puts the "listed right now" findings last',
    (kind, instant) => {
      const { payload } = composeReport(ctxFor(kind, instant), { siteUrl: SITE })
      const topics = payload.findings.map((f) => f.topic)
      expect(topics[0]).toBe('volume')
      const firstFriction = topics.indexOf('friction')
      if (firstFriction >= 0) expect(topics.slice(firstFriction).every((t) => t === 'friction')).toBe(true)
    },
  )
})

describe('seo', () => {
  const build = (kind: InsightKind, instant: string): ReportRow => {
    const { payload } = composeReport(ctxFor(kind, instant), { siteUrl: SITE, now: new Date('2026-12-06T00:00:00Z') })
    return { id: 'x', kind, period_key: payload.key, status: 'published', payload, finding_ids: [], rates_used: {}, created_at: payload.generatedAt, updated_at: payload.generatedAt, published_at: payload.generatedAt }
  }

  it('describes a weekly report as an article with a breadcrumb and no dataset', () => {
    const ld = reportJsonLd(build('weekly', '2026-12-02T12:00:00Z')) as unknown as { '@graph': { '@type': string }[] }
    expect(ld['@graph'].map((n) => n['@type'])).toEqual(['Article', 'BreadcrumbList'])
  })

  it('adds a Dataset with a download per table for monthly and longer', () => {
    const row = build('monthly', '2026-11-15T12:00:00Z')
    const ld = reportJsonLd(row) as unknown as { '@graph': { '@type': string; distribution?: unknown[]; spatialCoverage?: string }[] }
    const ds = ld['@graph'].find((n) => n['@type'] === 'Dataset')!
    expect(ds.distribution).toHaveLength(1 + row.payload.dataset!.length)
    expect(ds.spatialCoverage).toBe('United States')
  })

  it('keeps the meta description within a search snippet', () => {
    expect(reportMeta(build('monthly', '2026-11-15T12:00:00Z')).description.length).toBeLessThanOrEqual(160)
  })
})

describe('buildRoleTrend', () => {
  const guide = ROLE_GUIDES[0]
  const metrics = (open: number, n = 40, p50: number | null = 150_000) => ({
    open_roles: open, companies: 90, dated: open, posted_24h: 5, posted_7d: 30, remote: open / 4,
    salary_n: n, salary_listed: n, salary_p50: p50, days_p50: 20, over30: 10, over60: 2,
  })
  const series = (days: number, step = 1): DailyRow[] =>
    Array.from({ length: Math.floor(days / step) + 1 }, (_, i) => ({
      day: new Date(Date.UTC(2026, 9, 1) + i * step * 86_400_000).toISOString().slice(0, 10),
      metrics: metrics(1000 + i * 10),
    }))

  it('says nothing until there is enough history', () => {
    expect(buildRoleTrend(guide, series(MIN_EVERGREEN_DAYS - 2))).toBeNull()
    expect(buildRoleTrend(guide, [])).toBeNull()
  })

  it('needs a real series, not two snapshots far apart', () => {
    expect(buildRoleTrend(guide, series(90, 45))).toBeNull()
  })

  it('builds weekly points and a four-week change once there is enough history', () => {
    const t = buildRoleTrend(guide, series(70))!
    expect(t.days).toBe(70)
    expect(t.weekly.length).toBeLessThanOrEqual(12)
    expect(t.weekly.length).toBeGreaterThan(8)
    expect(t.openRolesChange!.ratio).toBeGreaterThan(1)
    expect(t.latest.pay).toBe(150_000)
  })

  it('hides pay where too few salaries are stated', () => {
    const rows = series(70).map((r) => ({ ...r, metrics: metrics(r.metrics.open_roles, 6) }))
    const t = buildRoleTrend(guide, rows)!
    expect(t.latest.pay).toBeNull()
    expect(t.weekly.every((w) => w.pay === null)).toBe(true)
  })
})
