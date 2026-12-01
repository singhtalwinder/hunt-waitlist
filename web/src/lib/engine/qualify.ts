import { parseLocation, type MarketRegion } from './location'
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
