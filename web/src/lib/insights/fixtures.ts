import { baselineOf, periodOf, sampleScale, vsPhrase, whenPhrase } from './periods'
import type { FindingContext, FrictionStats, GroupStat, PeriodStats } from './types'

const group = (key: string, n: number, o: Partial<GroupStat> = {}): GroupStat => ({
  key,
  n,
  companies: Math.max(1, Math.round(n / 8)),
  remote: Math.round(n * 0.1),
  salary_n: Math.round(n * 0.1),
  p25: 80_000,
  p50: 120_000,
  p75: 170_000,
  ...o,
})

/** A believable week of data. `k` scales every count so a baseline can differ from the current period. */
export function makeStats(k = 1): PeriodStats {
  const s = (n: number) => Math.round(n * k)
  return {
    total: s(70_000),
    companies: s(5_000),
    workplace: { remote: s(6_500), hybrid: s(5_500), onsite: s(52_000), unknown: s(6_000) },
    salary: { n: s(6_000), listed: s(8_500), p25: 95_000, p50: 140_000, p75: 190_000 },
    by_family: [
      group('retail_hospitality', s(8_000), { p50: 70_000, p25: 55_000, p75: 90_000 }),
      group('engineering', s(7_000), { p50: 165_000, p25: 125_000, p75: 210_000 }),
      group('healthcare', s(6_000), { p50: 95_000 }),
      group('operations', s(5_000), { p50: 118_000 }),
      group('sales', s(4_500), { p50: 105_000 }),
      group('ml_ai', s(k === 1 ? 3_000 : 2_400), { p50: 190_000, p25: 150_000, p75: 240_000 }),
      group('data', s(2_800), { p50: 135_000 }),
      group('other', s(9_000)),
    ],
    by_country: [
      group('US', s(40_000), { p50: 150_000 }),
      group('IN', s(4_000), { p50: 30_000 }),
      group('GB', s(4_000), { p50: 85_000 }),
      group('CA', s(3_000), { p50: 110_000 }),
      group('DE', s(2_500), { p50: 90_000 }),
    ],
    by_industry: [
      group('retail_ecommerce', s(8_000)),
      group('healthcare_providers', s(7_000)),
      group('software_internet', s(6_500), { p50: 175_000 }),
      group('financial_services', s(5_500)),
      group('professional_services', s(5_000)),
    ],
    by_seniority: [
      group('senior', s(8_000), { p50: 160_000 }),
      group('manager', s(5_000)),
      group('junior', s(k === 1 ? 4_200 : 3_600), { p50: 88_000 }),
      group('director', s(2_000)),
      group('intern', s(1_000)),
      group('mid', s(900)),
    ],
    by_size_band: [],
    by_company_type: [],
    top_companies: [
      { id: 'c1', name: 'Alpha Stores', domain: 'alpha.example', n: s(2_000) },
      { id: 'c2', name: 'Beta Health', domain: 'beta.example', n: s(k === 1 ? 900 : 300) },
      { id: 'c3', name: 'Gamma Bank', domain: 'gamma.example', n: s(800) },
      { id: 'c4', name: 'Delta Tech', domain: 'delta.example', n: s(700) },
      { id: 'c5', name: 'Epsilon Foods', domain: 'epsilon.example', n: s(600) },
    ],
    top_skills: [
      { key: 'Excel', n: s(3_000) },
      { key: 'Python', n: s(k === 1 ? 2_400 : 1_800) },
      { key: 'SQL', n: s(1_500) },
      { key: 'AWS', n: s(1_300) },
      { key: 'Salesforce', n: s(1_000) },
      { key: 'CI/CD', n: s(900) },
    ],
    with_skills: s(20_000),
    top_titles: [
      { key: 'registered nurse', n: s(500), companies: 40 },
      { key: 'store manager', n: s(400), companies: 30 },
      { key: 'software engineer', n: s(380), companies: 120 },
      { key: 'customer service rep', n: s(300), companies: 25 },
      { key: 'forward deployed engineer', n: s(k === 1 ? 90 : 12), companies: 30 },
      { key: 'warehouse associate', n: s(250), companies: 15 },
      { key: 'self storage manager', n: s(420), companies: 1 },
    ],
    requirements: {
      n: s(30_000),
      visa_yes: s(260),
      visa_no: s(2_800),
      edu_n: s(16_000),
      degree: s(10_700),
      no_degree: s(5_300),
      years_n: s(14_000),
      years_p50: 3,
      clearance: s(500),
      on_call: s(800),
    },
  }
}

export function makeFriction(): FrictionStats {
  return {
    stock: { n: 12_000, over30: 4_200, over60: 2_100, over90: 800, p50_days: 21 },
    by_family: [
      { key: 'engineering', n: 2_000, over30: 900, over60: 500 },
      { key: 'sales', n: 1_500, over30: 450, over60: 200 },
      { key: 'healthcare', n: 1_200, over30: 300, over60: 120 },
      { key: 'operations', n: 1_000, over30: 330, over60: 150 },
      { key: 'finance', n: 800, over30: 240, over60: 110 },
    ],
    by_country: [],
    by_industry: [],
    top_employers: [],
    flow: { posted: 9_000, relisted: 270, by_family: [] },
    events: { reopened: 5, date_changed: 140, title_changed: 60, pay_added: 90, pay_changed: 10, taken_down: 3_000 },
  }
}

export function makeContext(o: Partial<FindingContext> = {}): FindingContext {
  const period = periodOf('weekly', new Date('2026-12-02T12:00:00Z'))
  const baseline = baselineOf(period)
  const kind = period.kind
  return {
    kind,
    period,
    baseline,
    cur: makeStats(1),
    prev: makeStats(0.9),
    cohortCur: makeStats(1),
    cohortPrev: makeStats(0.94),
    friction: makeFriction(),
    scale: sampleScale(kind),
    country: 'US',
    place: 'on Hunt in the US',
    when: whenPhrase(period, 'on Hunt in the US'),
    vs: vsPhrase(kind),
    ...o,
  }
}
