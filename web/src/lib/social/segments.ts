import { POPULAR_DOMAINS } from '@/lib/live/brands'
import { MAX_POST_ROLES, MIN_POST_ROLES, type PostRole, type Segment } from './job-tweet'
import { US_STATES, countryName } from './places'

/** Plain-English names for `companies.industry`. Staffing and "other" are never posted. */
export const INDUSTRY_LABELS: Record<string, string> = {
  software_internet: 'Software & Internet',
  hardware_semiconductors: 'Hardware & Semiconductors',
  telecom: 'Telecom',
  financial_services: 'Financial Services',
  insurance: 'Insurance',
  healthcare_providers: 'Healthcare',
  pharma_biotech: 'Pharma & Biotech',
  medical_devices: 'Medical Devices',
  education: 'Education',
  retail_ecommerce: 'Retail & E-commerce',
  consumer_goods: 'Consumer Goods',
  food_beverage: 'Food & Beverage',
  hospitality_travel: 'Hospitality & Travel',
  media_entertainment: 'Media & Entertainment',
  advertising_marketing: 'Advertising & Marketing',
  professional_services: 'Professional Services',
  real_estate_construction: 'Real Estate & Construction',
  manufacturing_industrial: 'Manufacturing',
  automotive: 'Automotive',
  aerospace_defense: 'Aerospace & Defense',
  energy_utilities: 'Energy & Utilities',
  transportation_logistics: 'Transportation & Logistics',
  agriculture_environment: 'Agriculture & Environment',
  nonprofit_government: 'Nonprofit & Government',
}

/** One new, eligible job from the hour, with everything needed to place it in a segment. */
export interface PoolRole extends PostRole {
  companyId: string
  domain: string
  /** ISO country codes. */
  countries: string[]
  /** US state code when the job is in the US and the state could be read. */
  state: string | null
  industry: string | null
}

/** How many of each kind of segment to offer in one email. */
export const SEGMENTS_PER_KIND = { country: 2, state: 2, industry: 2 } as const

/**
 * Best role per company, best first: roles that list a salary (the strongest hook), then well-known employers
 * (most famous first), then the order Hunt found them. One role per employer so a big company cannot fill a post.
 * Employers in `used` (already shown in an earlier draft) are moved to the end.
 */
export function rankRoles(pool: PoolRole[], used: ReadonlySet<string> = new Set()): PoolRole[] {
  const brand = new Map<string, number>(POPULAR_DOMAINS.map((d, i) => [d, i]))
  const NONE = 1e9
  const sorted = pool
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const salary = Number(!!b.r.salary) - Number(!!a.r.salary)
      return salary || (brand.get(a.r.domain) ?? NONE) - (brand.get(b.r.domain) ?? NONE) || a.i - b.i
    })
  const seen = new Set<string>()
  const out: PoolRole[] = []
  for (const { r } of sorted) {
    if (seen.has(r.companyId)) continue
    seen.add(r.companyId)
    out.push(r)
  }
  // Employers an earlier draft already showed go last (not away), so each draft leads with roles you have not seen yet
  // but a small segment can still reach the minimum.
  return [...out.filter((r) => !used.has(r.companyId)), ...out.filter((r) => used.has(r.companyId))]
}

function toSegment(
  kind: Segment['kind'],
  label: string,
  group: PoolRole[],
  approximate: boolean,
  used: Set<string>,
  count = group.length,
): Segment | null {
  const ranked = rankRoles(group, used)
  if (ranked.length < MIN_POST_ROLES) return null
  for (const r of ranked.slice(0, MAX_POST_ROLES)) used.add(r.companyId)
  return {
    kind,
    label,
    roles: ranked.slice(0, MAX_POST_ROLES).map(({ title, company, where, salary }) => ({ title, company, where, salary })),
    count,
    approximate,
  }
}

/** The biggest groups first: by distinct employers (what a post can list), then by roles. */
function topGroups(groups: Map<string, PoolRole[]>, limit: number): [string, PoolRole[]][] {
  const size = (g: PoolRole[]) => new Set(g.map((r) => r.companyId)).size
  return [...groups.entries()]
    .filter(([, g]) => size(g) >= MIN_POST_ROLES)
    .sort((a, b) => size(b[1]) - size(a[1]) || b[1].length - a[1].length)
    .slice(0, limit)
}

function groupBy(pool: PoolRole[], keys: (r: PoolRole) => string[]): Map<string, PoolRole[]> {
  const out = new Map<string, PoolRole[]>()
  for (const r of pool) for (const k of new Set(keys(r))) out.set(k, [...(out.get(k) ?? []), r])
  return out
}

/**
 * The drafts to offer for one hour: everything, then the busiest countries, US states and industries, each only when
 * it has enough different employers to fill a post. `totalNew` is the exact count for the hour; `approximate` says
 * the pool did not cover all of it, so segment counts are lower bounds.
 */
export function planSegments(pool: PoolRole[], totalNew: number, approximate: boolean): Segment[] {
  const out: Segment[] = []
  // Employers already shown, so each draft offers different roles to choose between where the hour has enough.
  const used = new Set<string>()
  const all = toSegment('all', '', pool, false, used, totalNew)
  if (all) out.push(all)

  for (const [code, group] of topGroups(groupBy(pool, (r) => r.countries), SEGMENTS_PER_KIND.country)) {
    const seg = toSegment('country', countryName(code), group, approximate, used)
    if (seg) out.push(seg)
  }
  for (const [code, group] of topGroups(groupBy(pool, (r) => (r.state ? [r.state] : [])), SEGMENTS_PER_KIND.state)) {
    const seg = toSegment('state', US_STATES[code] ?? code, group, approximate, used)
    if (seg) out.push(seg)
  }
  const industries = groupBy(pool, (r) => (r.industry && INDUSTRY_LABELS[r.industry] ? [r.industry] : []))
  for (const [key, group] of topGroups(industries, SEGMENTS_PER_KIND.industry)) {
    const seg = toSegment('industry', INDUSTRY_LABELS[key], group, approximate, used)
    if (seg) out.push(seg)
  }
  return out
}
