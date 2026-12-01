import { COUNTRIES as ISO_COUNTRIES } from '../candidate/countries'
import { CITIES, CITY_BY_SLUG } from './cities'

/** Where a page is scoped: one city, one country, or remote roles anywhere. */
export interface Location {
  kind: 'city' | 'country' | 'remote'
  slug: string
  /** "New York", "United States", "Remote". */
  name: string
  /** Reads after a role: "jobs in New York", "jobs in the United States", "remote jobs". */
  phrase: string
  /** ISO code for countries, and the home country of a city. */
  country?: string
}

const FEATURED_COUNTRIES: { code: string; slug: string; name: string; the?: boolean }[] = [
  { code: 'US', slug: 'united-states', name: 'United States', the: true },
  { code: 'GB', slug: 'united-kingdom', name: 'United Kingdom', the: true },
  { code: 'CA', slug: 'canada', name: 'Canada' },
  { code: 'DE', slug: 'germany', name: 'Germany' },
  { code: 'FR', slug: 'france', name: 'France' },
  { code: 'NL', slug: 'netherlands', name: 'Netherlands', the: true },
  { code: 'IE', slug: 'ireland', name: 'Ireland' },
  { code: 'ES', slug: 'spain', name: 'Spain' },
  { code: 'PT', slug: 'portugal', name: 'Portugal' },
  { code: 'IT', slug: 'italy', name: 'Italy' },
  { code: 'SE', slug: 'sweden', name: 'Sweden' },
  { code: 'DK', slug: 'denmark', name: 'Denmark' },
  { code: 'NO', slug: 'norway', name: 'Norway' },
  { code: 'FI', slug: 'finland', name: 'Finland' },
  { code: 'PL', slug: 'poland', name: 'Poland' },
  { code: 'CH', slug: 'switzerland', name: 'Switzerland' },
  { code: 'AT', slug: 'austria', name: 'Austria' },
  { code: 'BE', slug: 'belgium', name: 'Belgium' },
  { code: 'CZ', slug: 'czechia', name: 'Czechia' },
  { code: 'IN', slug: 'india', name: 'India' },
  { code: 'AU', slug: 'australia', name: 'Australia' },
  { code: 'JP', slug: 'japan', name: 'Japan' },
  { code: 'BR', slug: 'brazil', name: 'Brazil' },
  { code: 'MX', slug: 'mexico', name: 'Mexico' },
  { code: 'IL', slug: 'israel', name: 'Israel' },
  { code: 'AE', slug: 'united-arab-emirates', name: 'United Arab Emirates', the: true },
]

/** Names that read "in the ...". */
const TAKES_THE = /^(united|.*republic|.*islands|philippines|bahamas|gambia|maldives|seychelles|comoros|netherlands|congo|vatican)/i

/**
 * Every other country gets a page too. A page only exists once it has enough open roles (see counts.ts), so
 * listing them all costs nothing and a country appears as soon as its jobs do.
 */
const COUNTRIES = [
  ...FEATURED_COUNTRIES,
  ...ISO_COUNTRIES.filter((c) => !c.label.includes(',') && !FEATURED_COUNTRIES.some((f) => f.code === c.id)).map((c) => ({
    code: c.id,
    slug: c.label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    name: c.label,
    the: TAKES_THE.test(c.label),
    // City-states (Singapore, Monaco) are already a city page.
  })).filter((c) => !CITY_BY_SLUG.has(c.slug)),
]

export const REMOTE: Location = { kind: 'remote', slug: 'remote', name: 'Remote', phrase: 'remote' }

export const LOCATIONS: Location[] = [
  REMOTE,
  ...COUNTRIES.map((c): Location => ({ kind: 'country', slug: c.slug, name: c.name, phrase: `in ${c.the ? 'the ' : ''}${c.name}`, country: c.code })),
  ...CITIES.map((c): Location => ({ kind: 'city', slug: c.slug, name: c.name, phrase: `in ${c.name}`, country: c.country })),
]

const BY_SLUG = new Map(LOCATIONS.map((l) => [l.slug, l]))
const COUNTRY_SLUG_BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c.slug]))

export const getLocation = (slug: string): Location | undefined => BY_SLUG.get(slug)

/** The job-table value to filter on: a city slug, an ISO country code, or null for remote. */
export function filterValue(loc: Location): string | null {
  if (loc.kind === 'city') return loc.slug
  if (loc.kind === 'country') return loc.country ?? null
  return null
}

/** Maps a (kind, raw value) pair from the database counts to a location slug we have a page for. */
export function slugFor(kind: string, value: string): string | undefined {
  if (kind === 'city') return CITY_BY_SLUG.has(value) ? value : undefined
  if (kind === 'country') return COUNTRY_SLUG_BY_CODE.get(value)
  if (kind === 'remote') return REMOTE.slug
  return undefined
}

/** Heading for a role in a place: "Software engineer jobs in New York", "Remote software engineer jobs". */
export function roleHeading(role: string, loc: Location): string {
  return loc.kind === 'remote' ? `Remote ${role.toLowerCase()} jobs` : `${role} jobs ${loc.phrase}`
}

/** Lowercase noun phrase for sentences: "software engineer jobs in New York", "remote software engineer jobs". */
export function rolePhrase(role: string, loc: Location): string {
  return loc.kind === 'remote' ? `remote ${role.toLowerCase()} jobs` : `${role.toLowerCase()} jobs ${loc.phrase}`
}

/** "160+" style number for titles and descriptions: stable between crawls and never overstates. */
export function roundedCount(n: number): string {
  const step = n >= 1000 ? 100 : n >= 100 ? 10 : 5
  return `${(Math.floor(n / step) * step).toLocaleString('en-US')}+`
}
