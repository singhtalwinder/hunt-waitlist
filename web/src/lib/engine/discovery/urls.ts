/**
 * Pure URL classification for careers discovery. Works on paths alone so it can be run over
 * every URL in a sitemap without fetching anything.
 */

const CAREER_WORD =
  /^(careers?|jobs?|join(-us|-the-team|-our-team)?|work(-with|-for|-at)-us|hiring|we-?re-hiring|vacanc(y|ies)|opportunit(y|ies)|openings?|positions?|roles?|open-(positions|roles|jobs)|current-(openings|vacancies|roles)|job-(openings|search|listings|board))$/

/** Path segments that can wrap a careers page without changing what it is: /company/careers, /en/jobs. */
const WRAPPER = /^(company|about|about-us|life|people|team|work-here|en|us|uk|eu)$/

/** Final segments that mean "the list", not one job. */
const LISTING_TAIL =
  /^(open-(positions|roles|jobs)|openings?|all(-jobs|-roles|-positions)?|current-(openings|vacancies|roles)|job-(openings|search|listings|board)|search|positions|jobs|roles|vacancies|listings|opportunities|list|browse|apply|thank-?you|thanks)$/

/** Segments that put a URL outside a careers section even when "jobs" appears in it. */
const NOT_CAREERS_SEGMENT =
  /^(blog|news|press|newsroom|privacy|terms|legal|login|signup|sign-up|cookies?|events?|stories|story|resources|insights|customers|case-studies|guides|podcast|webinars?|docs|help|support|feed|rss|category|categories|tags?|departments?|locations?|teams?|page|pages|tag|author|authors|wp-content|wp-json)$/

const LOCALE = /^[a-z]{2}([_-][a-z]{2})?$/
const ASSET_EXT = /\.(pdf|jpe?g|png|gif|svg|webp|xml|json|css|js|ico|txt|zip|mp4)$/i

function segmentsOf(url: string): string[] | null {
  try {
    return new URL(url).pathname
      .toLowerCase()
      .split('/')
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s)
        } catch {
          return s
        }
      })
  } catch {
    return null
  }
}

function withoutLocale(segments: string[]): string[] {
  return segments.length > 1 && LOCALE.test(segments[0]) && !CAREER_WORD.test(segments[0]) ? segments.slice(1) : segments
}

/**
 * Is this a careers landing or job-list page ("/careers", "/company/careers", "/careers/open-positions")?
 * Returns a score (higher is more likely the page that lists jobs); 0 means no.
 */
export function listingScore(url: string): number {
  const all = segmentsOf(url)
  if (!all || all.some((s) => ASSET_EXT.test(s))) return 0
  const segments = withoutLocale(all)
  if (!segments.length || segments.length > 3) return 0
  if (segments.some((s) => NOT_CAREERS_SEGMENT.test(s))) return 0
  if (!segments.some((s) => CAREER_WORD.test(s))) return 0
  if (!segments.every((s) => CAREER_WORD.test(s) || WRAPPER.test(s) || LISTING_TAIL.test(s))) return 0

  let score = 100 - (segments.length - 1) * 15
  const last = segments[segments.length - 1]
  if (/^(careers?|jobs?)$/.test(last)) score += 10
  if (/^(open-(positions|roles|jobs)|openings?|all-jobs|current-openings|job-openings|job-search|positions)$/.test(last)) score += 5
  if (segments.some((s) => WRAPPER.test(s) && !LOCALE.test(s))) score -= 5
  return score
}

export function isListingUrl(url: string): boolean {
  return listingScore(url) > 0
}

/**
 * Is this one job's detail page? Needs a careers keyword segment followed by something that
 * looks like a posting slug or id. "/careers/engineering" (a department page) is not a job;
 * "/careers/senior-engineer-4821" is.
 */
export function isJobDetailUrl(url: string): boolean {
  const all = segmentsOf(url)
  if (!all || all.length < 2 || ASSET_EXT.test(all[all.length - 1])) return false
  const segments = withoutLocale(all)
  if (segments.some((s) => NOT_CAREERS_SEGMENT.test(s))) return false

  const keyword = segments.findIndex((s) => /^(jobs?|careers?|positions?|openings?|vacanc(y|ies)|roles?|opportunit(y|ies)|open-(positions|roles|jobs))$/.test(s))
  if (keyword < 0 || keyword >= segments.length - 1) return false

  const rest = segments.slice(keyword + 1)
  const last = rest[rest.length - 1]
  if (LISTING_TAIL.test(last) || CAREER_WORD.test(last) || WRAPPER.test(last)) return false
  // A lone plain word ("engineering", "sales") is a category; real postings carry a multi-word slug or an id.
  if (rest.length === 1 && /^[a-z]+$/.test(last)) return false
  return /[a-z0-9]/.test(last) && last.length >= 3
}

/** Path above the job slug: "/careers/positions/senior-engineer" -> "/careers/positions". */
export function jobPathPrefix(url: string): string | null {
  try {
    const u = new URL(url)
    const parts = u.pathname.split('/').filter(Boolean)
    return parts.length > 1 ? `/${parts.slice(0, -1).join('/')}` : null
  } catch {
    return null
  }
}

/**
 * The path prefix that holds (nearly) all of a site's job URLs. Returned only when one prefix
 * dominates, so a site with localized or split sections is left unfiltered instead of losing jobs.
 */
export function dominantJobPrefix(urls: string[], minShare = 0.8): { prefix: string; count: number } | null {
  const counts = new Map<string, number>()
  for (const url of urls) {
    const prefix = jobPathPrefix(url)
    if (prefix) counts.set(prefix, (counts.get(prefix) ?? 0) + 1)
  }
  const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1])
  if (!top || top[1] < Math.max(3, urls.length * minShare)) return null
  return { prefix: top[0], count: top[1] }
}
