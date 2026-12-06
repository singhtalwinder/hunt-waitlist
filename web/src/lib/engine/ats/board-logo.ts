import { fetchHtml, fetchJson } from '../http'
import type { AtsMethod, Recipe } from '../types'

/**
 * The company's own logo, taken from its job board. For a company known only by that board (no website to read an icon
 * from) this is the only place a logo can come from.
 *
 * Only places that were checked to hold the company's own logo are used, never "the page's icon": every board page also
 * carries its vendor's icon (Greenhouse's apple-touch-icon, Personio's favicon, Lever's wordmark), and showing that as a
 * company's logo would be worse than showing none. So each vendor here has either an API field or an exact image
 * location that only a customer's upload can have.
 */

/** Where each vendor's board page keeps the logo a customer uploaded. Anything else on the page is the vendor's own. */
/**
 * The rest of an image address. A bare `)` ends it (so `url(...)` in CSS stops in the right place), but a balanced pair
 * stays inside: customers upload files named like `Logo_(Blue).png`, and cutting there gives a 403.
 */
const URL_TAIL = String.raw`(?:[^"'\s()<>\\]|\([^"'\s()<>\\]*\))`

const PAGE_LOGO: Partial<Record<AtsMethod, RegExp>> = {
  greenhouse: new RegExp(String.raw`https:\/\/[a-z0-9-]*recruiting\.cdn\.greenhouse\.io\/external_greenhouse_job_boards\/logos\/${URL_TAIL}+`, 'gi'),
  personio: new RegExp(String.raw`https:\/\/assets\.cdn\.personio\.de\/logos\/\d+\/${URL_TAIL}+`, 'gi'),
  teamtailor: new RegExp(String.raw`https:\/\/images\.teamtailor-cdn\.com\/images\/s3\/teamtailor-production\/logotype${URL_TAIL}*`, 'gi'),
}

/** Board page addresses to try, in order. */
export function boardPageUrls(recipe: Pick<Recipe, 'method' | 'atsSlug'>): string[] {
  const slug = recipe.atsSlug ? encodeURIComponent(recipe.atsSlug) : null
  if (!slug) return []
  switch (recipe.method) {
    case 'greenhouse':
      return [`https://job-boards.greenhouse.io/${slug}`, `https://job-boards.eu.greenhouse.io/${slug}`]
    case 'personio':
      return [`https://${slug}.jobs.personio.de/`, `https://${slug}.jobs.personio.com/`]
    case 'teamtailor':
      return [`https://${slug}.teamtailor.com/`]
    default:
      return []
  }
}

/** The logo addresses on a board page, in page order. Pure: what the page says, nothing fetched. */
export function logoUrlsFromBoardPage(method: string, html: string): string[] {
  const pattern = PAGE_LOGO[method as AtsMethod]
  if (!pattern) return []
  const urls = [...html.matchAll(new RegExp(pattern.source, 'gi'))].map((m) => m[0].replace(/&amp;/g, '&'))
  return [...new Set(urls)]
}

/** Workable's account record: the customer's logo and the website they entered. */
export interface WorkableAccount {
  logo: string | null
  website: string | null
}

export function parseWorkableAccount(data: unknown): WorkableAccount {
  const record = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return { logo: text(record.logo), website: text(record.url) }
}

export async function fetchWorkableAccount(slug: string): Promise<WorkableAccount | null> {
  try {
    const { data } = await fetchJson(`https://apply.workable.com/api/v1/accounts/${encodeURIComponent(slug)}`, { retries: 0, timeoutMs: 10_000 })
    return parseWorkableAccount(data)
  } catch {
    return null
  }
}

/** Ashby's theme logos, the square one first. */
export function ashbyLogoUrls(data: unknown): string[] {
  const theme = (((data as { data?: { organization?: { theme?: unknown } | null } })?.data?.organization ?? {}) as { theme?: Record<string, unknown> | null }).theme
  return [theme?.logoSquareImageUrl, theme?.logoWordmarkImageUrl].filter((u): u is string => typeof u === 'string' && /^https:\/\//.test(u))
}

async function fetchAshbyLogos(slug: string): Promise<string[]> {
  try {
    const { data } = await fetchJson('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiOrganizationFromHostedJobsPageName', {
      body: {
        operationName: 'ApiOrganizationFromHostedJobsPageName',
        variables: { organizationHostedJobsPageName: slug, searchContext: 'JobBoard' },
        query:
          'query ApiOrganizationFromHostedJobsPageName($organizationHostedJobsPageName: String!, $searchContext: OrganizationSearchContext) { organization: organizationFromHostedJobsPageName(organizationHostedJobsPageName: $organizationHostedJobsPageName, searchContext: $searchContext) { theme { logoSquareImageUrl logoWordmarkImageUrl } } }',
      },
      retries: 0,
      timeoutMs: 10_000,
    })
    return ashbyLogoUrls(data)
  } catch {
    return []
  }
}

/** Candidate logo addresses for a board, best first. Empty when the vendor has no verified place for one. Never throws. */
export async function boardLogoUrls(recipe: Pick<Recipe, 'method' | 'atsSlug'>): Promise<string[]> {
  const slug = recipe.atsSlug
  if (!slug) return []
  if (recipe.method === 'workable') {
    const logo = (await fetchWorkableAccount(slug))?.logo
    return logo && /^https:\/\//.test(logo) ? [logo] : []
  }
  if (recipe.method === 'ashby') return fetchAshbyLogos(slug)

  for (const url of boardPageUrls(recipe)) {
    try {
      const page = await fetchHtml(url, { retries: 0, timeoutMs: 10_000, allowHttpErrors: true })
      if (page.status >= 400) continue
      return logoUrlsFromBoardPage(recipe.method, page.body)
    } catch {
      // Not reachable here: try the next address.
    }
  }
  return []
}
