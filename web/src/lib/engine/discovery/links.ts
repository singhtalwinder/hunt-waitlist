/**
 * Using companies we already track to find new ones: which of their pages list other companies,
 * and which of the domains they link to are worth the cost of evaluating.
 */
import { rootDomain } from '../text'

/**
 * Pages on a company's site that list other companies. Ordered by how reliably they do:
 * investor portfolios and customer lists are almost all companies; integrations pages are
 * mostly software vendors. Press and "about" pages are deliberately absent: they link media.
 */
const HUB_KINDS: { rank: number; re: RegExp }[] = [
  { rank: 0, re: /\b(investors?|portfolio)\b/i },
  { rank: 1, re: /\b(customers?|clients?|case-stud(y|ies)|customer-stories|success-stories|trusted-by)\b/i },
  { rank: 2, re: /\b(partners?|ecosystem)\b/i },
  { rank: 3, re: /\b(integrations?)\b/i },
  // Outside software, companies list who they work with under other names: a retailer's brands and
  // suppliers, a hospital group's members and affiliates, a manufacturer's dealers and distributors.
  { rank: 4, re: /\b(brands?|our-brands|subsidiar(y|ies)|affiliates?|member-hospitals|hospitals|suppliers?|vendors?|dealers?|distributors?|retailers?|stockists?|sponsors?|alumni)\b/i },
]

/** Same-site links to pages that list other companies, best kinds first. */
export function pickHubLinks(links: { url: string; text: string }[], pageUrl: string, max = 4): string[] {
  const own = rootDomain(pageUrl)
  const found = new Map<string, number>()
  for (const { url, text } of links) {
    if (rootDomain(url) !== own) continue
    let path: string
    try {
      path = new URL(url).pathname
    } catch {
      continue
    }
    // The homepage itself and deep article URLs are not list pages.
    if (path.length <= 1 || path.split('/').filter(Boolean).length > 2) continue
    const kind = HUB_KINDS.find((k) => k.re.test(path.replace(/[/_]/g, ' ')) || k.re.test(text))
    if (!kind) continue
    const clean = url.replace(/[?#].*$/, '')
    found.set(clean, Math.min(found.get(clean) ?? kind.rank, kind.rank))
  }
  return [...found.entries()].sort((a, b) => a[1] - b[1]).slice(0, max).map(([url]) => url)
}

/** "randstad.nl" and "randstad.com.au" are one company; compare on the name part. */
export function domainLabel(domain: string): string {
  return (rootDomain(domain) ?? domain).split('.')[0].toLowerCase()
}

/** Drops domains whose name matches a company we track, and country variants of the same name within the batch. */
export function dedupeByLabel(domains: string[], knownLabels: ReadonlySet<string>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const domain of domains) {
    const label = domainLabel(domain)
    if (label.length < 2 || knownLabels.has(label) || seen.has(label)) continue
    seen.add(label)
    out.push(domain)
  }
  return out
}

const SOURCE_WEIGHT: Record<string, number> = {
  hn_hiring: 3,
  simplify: 3,
  remote_in_tech: 3,
  // Hiring on Workable right now; only its board couldn't be guessed.
  workable_search: 3,
  // Curated and large-employer lists name real, well-known organisations in every industry.
  industry_seeds: 3,
  // Publishes its jobs as machine-readable JobPosting data, so a job source is very likely to be found.
  jobposting: 3,
  wikidata: 2,
  yc: 2,
  a16z: 2,
  outbound_link: 1,
}

/**
 * Evaluation order for unevaluated candidates. A source that already says "hiring" outranks a bare
 * link, and each distinct tracked company that links to the domain is another vote (capped, so one
 * widely linked vendor can't crowd out everything else).
 */
export function candidatePriority(candidate: { discovered_from: string; inboundLinks: number }): number {
  return (SOURCE_WEIGHT[candidate.discovered_from] ?? 0) + Math.min(candidate.inboundLinks, 10)
}
