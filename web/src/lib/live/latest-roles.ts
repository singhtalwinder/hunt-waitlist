import { roleFamilyFromTitle } from '@/lib/engine/classify'
import { rolePageHref } from '@/lib/roles/content'
import { logoFor } from './brands'
import { isRecruitmentFirm } from './recruiters'

export const LATEST_ROLES = 20
/** Extra candidates so the landing list can still fill after dropping blurry logos. */
export const LATEST_POOL = 40
export const LATEST_PAGE = 1000
export const LATEST_MAX_PAGES = 8
/** Landing "Latest roles" only shows postings from the last day. */
export const LATEST_MAX_AGE_MS = 24 * 3600 * 1000
/** Tweet pool can reach back further so a quiet hour still has something to post. */
export const TWEET_MAX_AGE_MS = 14 * 24 * 3600 * 1000

export type LatestJob = {
  title: string
  locations: string[]
  countries: string[]
  workplace: string | null
  posted_at: string | null
  first_seen_at: string
  company_id: string
  role_family: string | null
}
export type LatestCompany = { id: string; name: string; domain: string; logo_url: string | null; status: string }

export type LatestRole = {
  title: string
  company: string
  domain: string
  logo: string
  where: string
  at: string
  atKind: 'posted' | 'found'
  /** `/jobs/{slug}` when this posting's family has an SEO guide. */
  href: string | null
}

/** PostgREST `not.in` list for company ids already considered on earlier pages. */
export function excludeCompanies(ids: Iterable<string>): string {
  return `(${[...ids].join(',')})`
}

/**
 * Keep one eligible role per company from jobs already ordered newest-first.
 * `seen` is the set of domains already taken, so callers can page without repeating an employer.
 */
export function takeLatestRoles(
  jobs: LatestJob[],
  byId: Map<string, LatestCompany>,
  now: number,
  limit: number,
  seen: Set<string>,
): LatestRole[] {
  const out: LatestRole[] = []
  for (const j of jobs) {
    const c = byId.get(j.company_id)
    if (!c) continue
    const at = j.posted_at ?? j.first_seen_at
    const ms = Date.parse(at)
    if (!Number.isFinite(ms) || ms > now || now - ms > LATEST_MAX_AGE_MS) continue
    if (j.title.length > 90 || seen.has(c.domain) || isRecruitmentFirm(c)) continue
    seen.add(c.domain)
    out.push({
      title: j.title,
      company: c.name.trim(),
      domain: c.domain,
      logo: logoFor(c.domain, c.logo_url),
      where: j.workplace === 'remote' ? 'Remote' : (j.locations[0] ?? j.countries[0] ?? ''),
      at,
      atKind: j.posted_at ? 'posted' : 'found',
      href: rolePageHref(j.role_family) ?? rolePageHref(roleFamilyFromTitle(j.title)),
    })
    if (out.length >= limit) break
  }
  return out
}
