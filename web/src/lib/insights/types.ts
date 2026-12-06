import type { InsightKind, Period } from './periods'

/** Shapes returned by the insight_stats / insight_friction / insight_snapshot SQL functions. */

export interface Tally {
  key: string
  n: number
}

export interface GroupStat {
  key: string
  n: number
  companies: number
  remote: number
  salary_n: number
  p25: number | null
  p50: number | null
  p75: number | null
}

export interface SalaryStat {
  n: number
  listed: number
  p25: number | null
  p50: number | null
  p75: number | null
}

export interface RequirementStats {
  n: number
  visa_yes: number
  visa_no: number
  edu_n: number
  degree: number
  no_degree: number
  years_n: number
  years_p50: number | null
  clearance: number
  on_call: number
}

export interface TopCompany {
  id: string
  name: string
  domain: string | null
  n: number
}

export interface PeriodStats {
  total: number
  companies: number
  workplace: Record<string, number>
  salary: SalaryStat
  by_family: GroupStat[]
  by_country: GroupStat[]
  by_industry: GroupStat[]
  by_seniority: GroupStat[]
  by_size_band: Tally[]
  by_company_type: Tally[]
  top_companies: TopCompany[]
  top_skills: Tally[]
  with_skills: number
  top_titles: (Tally & { companies?: number })[]
  requirements: RequirementStats
}

export interface FrictionGroup {
  key: string
  n: number
  over30: number
  over60: number
}

export interface FrictionStats {
  stock: { n: number; over30: number; over60: number; over90: number; p50_days: number | null }
  by_family: FrictionGroup[]
  by_country: FrictionGroup[]
  by_industry: FrictionGroup[]
  top_employers: { id: string; name: string; domain: string | null; n: number; over60: number }[]
  flow: { posted: number; relisted: number; by_family: { key: string; posted: number; relisted: number }[] }
  events: {
    reopened: number
    date_changed: number
    title_changed: number
    pay_added: number
    pay_changed: number
    taken_down: number
  }
}

export interface SnapshotRow {
  scope_type: 'all' | 'family' | 'country' | 'industry' | 'seniority' | 'workplace'
  scope_key: string
  metrics: {
    open_roles: number
    companies: number
    dated: number
    posted_24h: number
    posted_7d: number
    remote: number
    salary_n: number
    salary_listed: number
    salary_p50: number | null
    days_p50: number | null
    over30: number
    over60: number
  }
}

/** Everything a finding module needs. Baseline = the period it is compared with. */
export interface FindingContext {
  kind: InsightKind
  period: Period
  baseline: Period
  /** Whole period, all employers. Use for "how many" and for anything that is not compared across periods. */
  cur: PeriodStats
  /** Whole baseline. Only for context; do not subtract from `cur`, the employer set differs. */
  prev: PeriodStats
  /** Employers that existed before the baseline began: like-for-like for counts and shares across periods. */
  cohortCur: PeriodStats
  cohortPrev: PeriodStats
  friction: FrictionStats | null
  /** Scales minimum sample sizes: one day has fewer roles than a week. */
  scale: number
  /** ISO code the report is scoped to (null = every country). */
  country: string | null
  /** "in the US", or empty when unscoped. For headlines about things that are not tied to a period. */
  place: string
  /** How a headline places the period: "in week 49", "on Sat 5 Dec", "in November 2026". */
  when: string
  /** How a headline names the comparison: "the week before", "the same day last week". */
  vs: string
}

export type ChartSpec =
  | {
      type: 'bars'
      title: string
      unit: 'count' | 'percent' | 'usd'
      rows: { label: string; value: number; note?: string; highlight?: boolean }[]
    }
  | {
      type: 'range'
      title: string
      rows: { label: string; p25: number; p50: number; p75: number; n: number }[]
    }
  | {
      type: 'logos'
      title: string
      rows: { label: string; domain: string | null; /** Resolved logo URL, filled when the report is built. */ logo?: string | null; value: number; note?: string }[]
    }
  | {
      type: 'map'
      title: string
      rows: { code: string; label: string; value: number }[]
    }
  | {
      type: 'trend'
      title: string
      unit: 'count' | 'percent'
      points: { label: string; value: number }[]
    }

export type FindingTopic =
  | 'volume'
  | 'mix'
  | 'places'
  | 'industry'
  | 'remote'
  | 'seniority'
  | 'pay'
  | 'skills'
  | 'titles'
  | 'companies'
  | 'requirements'
  | 'friction'

export interface Finding {
  /** Stable per story and subject (e.g. `pay-family:ml_ai`), used to avoid repeating a story. */
  id: string
  topic: FindingTopic
  headline: string
  detail?: string
  /** What the figure suggests beyond Hunt, in hedged words and with no figures of its own. */
  implication?: string
  /** One figure for the big-number card. */
  stat: { value: string; label: string; delta?: string }
  chart?: ChartSpec
  /** Every figure quoted in the headline, so each can be traced. */
  numbers: Record<string, number | string | null>
  /** Roles behind the figure. */
  sample: number
  score: number
  /** On-site pages worth linking for SEO. */
  link?: { href: string; label: string }
}

/** One graphic. `chart` cards render the chart under the headline; `stat` cards lead with one big figure. */
export interface CardSpec {
  id: string
  template: 'cover' | 'stat' | 'chart'
  title: string
  stat?: Finding['stat']
  chart?: ChartSpec
  /** Cover cards: the headline figures. */
  tiles?: { value: string; label: string }[]
  findingId?: string
}

/** What every card in a report shares. */
export interface CardFrame {
  kicker: string
  periodLabel: string
  footer: string
}
