/**
 * A company is keyed by its website's domain. A company we only know from its job board (we found the board on
 * Greenhouse, Lever, Workable... but not the company's own site) is keyed by a stand-in domain ending in `.invalid`
 * (`acme.greenhouse.invalid`), which can never be a real site. Anything that reads a company's domain to open it, show
 * its logo or give it a page has to leave those alone; this is the one place that says which ones they are.
 */
export const PLACEHOLDER_SUFFIX = '.invalid'

/** True for the stand-in domain of a company known only by its job board. */
export const isPlaceholderDomain = (domain: string | null | undefined): boolean => !!domain && domain.trim().toLowerCase().endsWith(PLACEHOLDER_SUFFIX)

/** The company's website, or null when it has none we know of. Never a made-up address. */
export function companyWebsite(company: { domain: string; website?: string | null }): string | null {
  if (isPlaceholderDomain(company.domain)) return null
  return company.website || `https://${company.domain}`
}
