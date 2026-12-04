/**
 * Which country a company belongs to, for the market-health view and for evaluating first the employers in countries
 * people actually pick. Three sources, strongest first: the source that found it (Wikidata names the country), the
 * country of its open roles (set by `refresh_company_countries`), and, for companies we know nothing else about, the
 * country code of its domain.
 */

/** Country-code domains that name a country. Brand domains that only look like country codes (.io, .ai, .co, .me, .tv, .cc, .ly) are left out. */
const TLD_COUNTRY: Record<string, string> = {
  us: 'US', uk: 'GB', gb: 'GB', ie: 'IE', ca: 'CA', au: 'AU', nz: 'NZ',
  de: 'DE', fr: 'FR', nl: 'NL', es: 'ES', it: 'IT', pt: 'PT', be: 'BE', at: 'AT', ch: 'CH', lu: 'LU', li: 'LI',
  se: 'SE', no: 'NO', dk: 'DK', fi: 'FI', is: 'IS', pl: 'PL', cz: 'CZ', sk: 'SK', hu: 'HU', ro: 'RO', bg: 'BG',
  gr: 'GR', hr: 'HR', si: 'SI', lt: 'LT', lv: 'LV', ee: 'EE', mt: 'MT', cy: 'CY', rs: 'RS', ua: 'UA', ru: 'RU', tr: 'TR',
  in: 'IN', pk: 'PK', bd: 'BD', lk: 'LK', np: 'NP',
  sg: 'SG', my: 'MY', id: 'ID', th: 'TH', vn: 'VN', ph: 'PH', hk: 'HK', cn: 'CN', tw: 'TW', jp: 'JP', kr: 'KR', kz: 'KZ',
  ae: 'AE', sa: 'SA', qa: 'QA', kw: 'KW', bh: 'BH', om: 'OM', jo: 'JO', lb: 'LB', il: 'IL', eg: 'EG',
  za: 'ZA', ng: 'NG', ke: 'KE', gh: 'GH', tz: 'TZ', ug: 'UG', ma: 'MA', tn: 'TN', dz: 'DZ', et: 'ET',
  mx: 'MX', br: 'BR', ar: 'AR', cl: 'CL', pe: 'PE', uy: 'UY', ec: 'EC', cr: 'CR', pa: 'PA', do: 'DO',
}

/** The country a domain's code names ("acme.co.jp" is JP), or null for .com and other generic or brand endings. */
export function countryFromDomain(domain: string | null | undefined): string | null {
  const labels = (domain ?? '').toLowerCase().trim().replace(/\.$/, '').split('.')
  if (labels.length < 2) return null
  return TLD_COUNTRY[labels[labels.length - 1]] ?? null
}

/** What the evaluation queue knows about one country: people who want it and how many companies already have roles there. */
export interface MarketDemand {
  demand: number
  companies: number
}

const thinness = (m: MarketDemand) => (m.companies < 25 ? 3 : m.companies < 100 ? 2 : m.companies < 400 ? 1 : 0)

/**
 * Extra evaluation priority for a company in a country candidates picked where we have few employers. A country
 * nobody picked gets nothing (the region boost covers general coverage), and so does one we already cover well.
 * Thin coverage matters most; more people waiting adds a little.
 */
export function demandBoost(country: string | null | undefined, markets: ReadonlyMap<string, MarketDemand>): number {
  const m = country ? markets.get(country.toUpperCase()) : undefined
  if (!m || m.demand <= 0 || !thinness(m)) return 0
  return thinness(m) + (m.demand >= 10 ? 1 : 0)
}

/** Countries with unmet demand, most-wanted first: the ones whose unevaluated companies should be looked at early. */
export function demandedCountries(markets: ReadonlyMap<string, MarketDemand>): string[] {
  return [...markets]
    .filter(([, m]) => m.demand > 0 && thinness(m) > 0)
    .sort((a, b) => b[1].demand - a[1].demand)
    .map(([country]) => country)
}
