import { fetchWorkableAccount } from '../ats/board-logo'
import { findAtsFingerprints } from '../ats/fingerprint'
import { readYcBoard } from '../ats/yc'
import { HOSTING_DOMAINS, NOISE_DOMAINS } from '../extract/html'
import { fetchJson } from '../http'
import { rootDomain } from '../text'
import type { Recipe } from '../types'

// Evidence for which company a job board belongs to. Lives apart from `boards.ts` so `detect.ts` can use it
// (`boards.ts` imports `detect.ts`).

/**
 * Greenhouse and others link jobs to the company's own careers site (`stripe.com/jobs/search?gh_jid=…`).
 * Several jobs agreeing on a domain is the strongest evidence there is.
 */
export function domainFromJobUrls(jobs: { url: string; applyUrl: string | null }[]): string | null {
  const votes = new Map<string, number>()
  for (const job of jobs) {
    for (const url of [job.url, job.applyUrl]) {
      if (!url || findAtsFingerprints(url).length) continue
      const domain = rootDomain(url)
      if (!domain || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain) || !/\.[a-z]{2,}$/i.test(domain)) continue
      votes.set(domain, (votes.get(domain) ?? 0) + 1)
    }
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1])
  return best && best[1] >= Math.min(2, jobs.length) ? best[0] : null
}

/**
 * Domains the job descriptions link to or write out ("Learn more at www.acme.com.hk"), most-mentioned first. A company
 * names its own site in its postings whatever its country suffix is, which makes this far better evidence than a
 * guessed suffix. Vendor, social, hosting and noise domains are skipped. A domain has to appear in more than one job
 * unless the board has a single job. Each is only a lead: the site still has to vouch for the board.
 */
export function domainsFromDescriptions(jobs: { description: string | null }[], max = 3): string[] {
  const jobsWith = new Map<string, number>()
  let withText = 0
  for (const job of jobs) {
    if (!job.description) continue
    withText += 1
    const seen = new Set<string>()
    for (const m of job.description.matchAll(/(?:https?:\/\/|href=["']|\bwww\.)([a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s"'<>)]*)?)/gi)) {
      const url = m[0].replace(/^href=["']/i, '')
      const full = /^https?:/i.test(url) ? url : `https://${url}`
      if (findAtsFingerprints(full).length) continue
      const domain = rootDomain(full)
      if (!domain || NOISE_DOMAINS.test(domain) || HOSTING_DOMAINS.test(domain) || !/\.[a-z]{2,}$/i.test(domain)) continue
      seen.add(domain)
    }
    for (const d of seen) jobsWith.set(d, (jobsWith.get(d) ?? 0) + 1)
  }
  const need = withText <= 1 ? 1 : 2
  return [...jobsWith]
    .filter(([, n]) => n >= need)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([d]) => d)
}

/** Where a company may list a profile instead of a site of its own. Never the company's domain. */
const NOT_A_COMPANY_SITE = /(^|\.)(linkedin|facebook|instagram|twitter|x|tiktok|youtube|linktr|linktree|wa|github|medium)\.(com|ee|me|co)$/i

/**
 * The website a vendor holds for a customer, the one the customer entered themselves (Ashby and Workable). Authoritative,
 * so it is used as is. Null for any other vendor, or when the vendor doesn't know one.
 */
export async function vendorWebsite(recipe: Recipe): Promise<string | null> {
  if (!recipe.atsSlug) return null
  if (recipe.method === 'yc') {
    // The website the founders gave Y Combinator, on the company's own YC page.
    const site = await readYcBoard(recipe.atsSlug).then((b) => b.website, () => null)
    const domain = site ? rootDomain(site.startsWith('http') ? site : `https://${site}`) : null
    return domain && !NOT_A_COMPANY_SITE.test(domain) && !HOSTING_DOMAINS.test(domain) ? domain : null
  }
  if (recipe.method === 'workable') {
    const site = (await fetchWorkableAccount(recipe.atsSlug))?.website
    const domain = site ? rootDomain(site.startsWith('http') ? site : `https://${site}`) : null
    return domain && !NOT_A_COMPANY_SITE.test(domain) && !HOSTING_DOMAINS.test(domain) ? domain : null
  }
  if (recipe.method !== 'ashby') return null
  try {
    const { data } = await fetchJson<{ data?: { organization?: { publicWebsite?: unknown } | null } }>(
      'https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiOrganizationFromHostedJobsPageName',
      {
        body: {
          operationName: 'ApiOrganizationFromHostedJobsPageName',
          variables: { organizationHostedJobsPageName: recipe.atsSlug, searchContext: 'JobBoard' },
          query:
            'query ApiOrganizationFromHostedJobsPageName($organizationHostedJobsPageName: String!, $searchContext: OrganizationSearchContext) { organization: organizationFromHostedJobsPageName(organizationHostedJobsPageName: $organizationHostedJobsPageName, searchContext: $searchContext) { publicWebsite } }',
        },
        retries: 0,
        timeoutMs: 10_000,
      },
    )
    const site = data.data?.organization?.publicWebsite
    const domain = typeof site === 'string' ? rootDomain(site) : null
    // NOISE_DOMAINS (tools every site links to, like notion.com) is for links found on pages. This one is declared by the company itself.
    return domain && !NOT_A_COMPANY_SITE.test(domain) && !HOSTING_DOMAINS.test(domain) ? domain : null
  } catch {
    return null
  }
}

/**
 * Whether a board found by guessing its slug belongs to this company, and what shows it. A slug that merely exists
 * proves nothing (`pep` is a board for a different "Pep"), so one of these has to hold:
 * - the vendor's own record of the customer's website is the company's site (Ashby),
 * - the postings link to the company's own site (`acme.com/jobs?gh_jid=…`), several of them agreeing,
 * - the postings name the company's site in their text, in more than one posting.
 * A matching name is deliberately not enough: two unrelated employers share most short names.
 * Returns what confirmed it, or null when nothing does (the guess then stays a guess for a person to confirm).
 */
export async function confirmBoardOwner(
  recipe: Recipe,
  company: { domain: string },
  jobs: { url: string; applyUrl: string | null; description: string | null }[],
): Promise<string | null> {
  const own = rootDomain(company.domain) ?? company.domain.toLowerCase()
  if (!jobs.length || own.endsWith('.invalid')) return null

  if (domainFromJobUrls(jobs) === own) return `job links point to ${own}`
  if (domainsFromDescriptions(jobs, 5).includes(own)) return `job descriptions name ${own}`
  const declared = await vendorWebsite(recipe)
  if (declared === own) return `the board's own website setting is ${own}`
  return null
}
