import { isRecruitmentFirm } from '@/lib/live/recruiters'
import { isPlaceholderDomain } from './identity'
import { companySlug, domainCandidates } from './slug'

/** Below this many open roles a company has no page (the URL 404s), the same rule as thin location pages. */
export const MIN_COMPANY_ROLES = 5

export interface PageCandidate {
  name: string
  domain: string
  status: string
  active_job_count: number
}

/**
 * The slug of a company's page, or null when it has none. This is the one rule shared by the page itself, the
 * company map, the sitemap and the "other companies" links, so a link is never shown to a page that would 404.
 *
 * It judges by the stored `active_job_count`, not by counting jobs, so it is cheap enough to run over every company.
 * That column can run a few roles ahead of the live count, which only matters for a company right at the cutoff.
 */
export function companyPageSlug(c: PageCandidate): string | null {
  if (c.status !== 'active' || c.active_job_count < MIN_COMPANY_ROLES || isRecruitmentFirm(c)) return null
  // A company known only by its job board has no site to build a page around.
  if (isPlaceholderDomain(c.domain)) return null
  const slug = companySlug(c.domain)
  // The page finds its company from the slug alone, so a domain that can't be rebuilt from its slug has no page.
  return domainCandidates(slug).includes(c.domain.trim().toLowerCase()) ? slug : null
}
