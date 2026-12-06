import { countryShort, employerName, familyLabel, industryLabel, seniorityLabel } from './format'
import type { DatasetTable } from './report-types'
import type { FindingContext, GroupStat } from './types'

const round = (n: number | null | undefined) => (n == null ? null : Math.round(n))

function groupTable(name: string, label: (k: string) => string, rows: GroupStat[], total: number): DatasetTable {
  return {
    name,
    columns: ['key', 'name', 'new_roles', 'share_of_roles', 'employers', 'remote_roles', 'roles_with_stated_pay', 'pay_p25_usd', 'pay_median_usd', 'pay_p75_usd'],
    rows: rows.map((g) => [
      g.key,
      label(g.key),
      g.n,
      total ? Math.round((g.n / total) * 10_000) / 10_000 : null,
      g.companies,
      g.remote,
      g.salary_n,
      round(g.p25),
      round(g.p50),
      round(g.p75),
    ]),
  }
}

/**
 * The tables behind a monthly, quarterly or yearly report, for the CSV and JSON downloads. Plain figures with no
 * commentary, so anyone can check a claim or build their own chart. Pay is left empty where fewer than 15 roles state it.
 */
export function toDataset(ctx: FindingContext): DatasetTable[] {
  const { cur } = ctx
  const pay = (g: GroupStat): GroupStat => (g.salary_n >= 15 ? g : { ...g, p25: null, p50: null, p75: null })
  const tables: DatasetTable[] = [
    {
      name: 'summary',
      columns: ['metric', 'value'],
      rows: [
        ['period', ctx.period.label],
        ['new_roles', cur.total],
        ['employers', cur.companies],
        ['roles_with_stated_pay', cur.salary.listed],
        ['roles_in_pay_figures', cur.salary.n],
        ['pay_p25_usd', round(cur.salary.p25)],
        ['pay_median_usd', round(cur.salary.p50)],
        ['pay_p75_usd', round(cur.salary.p75)],
        ['remote_roles', cur.workplace.remote ?? 0],
        ['hybrid_roles', cur.workplace.hybrid ?? 0],
        ['onsite_roles', cur.workplace.onsite ?? 0],
        ['workplace_not_stated', cur.workplace.unknown ?? 0],
      ],
    },
    groupTable('role_families', familyLabel, cur.by_family.map(pay), cur.total),
    ...(ctx.country ? [] : [groupTable('countries', countryShort, cur.by_country.map(pay), cur.total)]),
    groupTable('industries', (k) => industryLabel(k), cur.by_industry.map(pay), cur.total),
    groupTable('seniority', seniorityLabel, cur.by_seniority.map(pay), cur.total),
    {
      name: 'skills',
      columns: ['skill', 'roles_naming_skill', 'share_of_roles_with_skills'],
      rows: cur.top_skills.map((s) => [s.key, s.n, cur.with_skills ? Math.round((s.n / cur.with_skills) * 10_000) / 10_000 : null]),
    },
    {
      name: 'job_titles',
      columns: ['title', 'postings', 'employers'],
      rows: cur.top_titles.filter((t) => (t.companies ?? 0) >= 5).map((t) => [t.key, t.n, t.companies ?? null]),
    },
    {
      name: 'employers',
      columns: ['employer', 'new_roles'],
      rows: cur.top_companies.map((c) => [employerName(c.name, c.domain), c.n]),
    },
  ]
  return tables
}

const csvCell = (v: string | number | null): string => {
  if (v == null) return ''
  const s = String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function tableToCsv(t: DatasetTable): string {
  return [t.columns, ...t.rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
