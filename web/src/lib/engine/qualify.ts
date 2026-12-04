import { isMarketRegion, parseLocation, type MarketRegion } from './location'
import type { ExtractedJob } from './types'

const TECH_TITLE =
  /\b(engineer|engineering|developer|software|data|machine learning|ml|ai|devops|sre|security|product|design(er)?|ux|frontend|backend|full[- ]?stack|platform|infrastructure|cloud|analyst|scientist|architect|qa|mobile|ios|android)\b/i

export interface Qualification {
  jobs: number
  inRegionJobs: number
  regionCounts: Record<MarketRegion, number>
  techShare: number
  /** The region with the most openings, or null when none of them has a usable location. */
  region: MarketRegion | null
}

/** Summarises a job list: how much of it has a usable location and how technical it is. */
export function qualifyJobs(jobs: ExtractedJob[]): Qualification {
  const regionCounts: Record<MarketRegion, number> = { us: 0, uk: 0, eu: 0, other: 0 }
  let inRegionJobs = 0
  let tech = 0
  for (const j of jobs) {
    const loc = parseLocation(j.location, { countryCodes: j.countryCodes, workplace: j.workplace })
    if (loc.inRegion) inRegionJobs += 1
    for (const r of loc.regions) regionCounts[r] += 1
    if (TECH_TITLE.test(j.title)) tech += 1
  }
  const [best] = (Object.entries(regionCounts) as [MarketRegion, number][]).sort((a, b) => b[1] - a[1])
  return {
    jobs: jobs.length,
    inRegionJobs,
    regionCounts,
    techShare: jobs.length ? tech / jobs.length : 0,
    region: best && best[1] > 0 ? best[0] : null,
  }
}

export function isInMarket(q: Pick<Qualification, 'jobs' | 'inRegionJobs'>): boolean {
  return q.inRegionJobs >= 3 || (q.jobs > 0 && q.inRegionJobs / q.jobs >= 0.2)
}

export type PlacementHow = 'jobs' | 'samples' | 'company'

/**
 * Whether a board is in a market we track. Job text wins; otherwise a few sampled job pages; otherwise
 * the company's own region (Wikidata HQ, a seed list). Enrichment already fills empty job locations
 * from that company region — evaluation has to accept the same fallback or those companies never scrape.
 */
export function evaluationPlacement(
  q: Pick<Qualification, 'jobs' | 'inRegionJobs' | 'region'>,
  companyRegion?: string | null,
  sampledRegion?: MarketRegion | null,
): { placed: boolean; region: MarketRegion | null; how: PlacementHow | null } {
  if (isInMarket(q)) return { placed: true, region: q.region, how: 'jobs' }
  if (sampledRegion) return { placed: true, region: sampledRegion, how: 'samples' }
  if (isMarketRegion(companyRegion)) return { placed: true, region: companyRegion, how: 'company' }
  return { placed: false, region: q.region, how: null }
}
