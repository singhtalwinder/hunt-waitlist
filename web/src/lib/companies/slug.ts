/**
 * Company page URLs are derived from the company's domain, so they need no extra column and never collide:
 * `stripe.com` becomes `/companies/stripe`, `notion.so` becomes `/companies/notion-so`. Only `.com` is dropped,
 * because it is by far the most common and the one people leave off when they search.
 */
export const companySlug = (domain: string): string =>
  domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.com$/, '')
    .replace(/\./g, '-')

/** Slugs with more dashes than this only try one dash as a dot, which keeps the lookup list small. */
const MAX_DASHES_FOR_ALL_COMBOS = 5

/**
 * Domains a slug could have come from. Each dash in a slug is either a real dash in the domain or a dot
 * (before the TLD, or a subdomain), so every combination is tried. The caller keeps only the candidate whose own
 * slug matches, which settles any ambiguity.
 */
export function domainCandidates(slug: string): string[] {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return []
  const dashes = [...slug].flatMap((ch, i) => (ch === '-' ? [i] : []))
  const out = new Set<string>([`${slug}.com`])

  const withDots = (positions: number[]) => {
    const chars = [...slug]
    for (const i of positions) chars[i] = '.'
    return chars.join('')
  }

  if (dashes.length <= MAX_DASHES_FOR_ALL_COMBOS) {
    for (let mask = 1; mask < 1 << dashes.length; mask++) {
      out.add(withDots(dashes.filter((_, bit) => mask & (1 << bit))))
    }
  } else {
    for (const i of dashes) out.add(withDots([i]))
  }
  return [...out].filter((d) => !d.startsWith('.') && !d.endsWith('.') && !d.includes('..'))
}
