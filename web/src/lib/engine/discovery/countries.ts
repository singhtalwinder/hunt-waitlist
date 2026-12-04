import { chunk, selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { countryFromDomain } from './country'

export interface CountryRefresh {
  /** Companies whose country now comes from where their open roles are. */
  fromJobs: number
  /** Companies with no country yet that got one from their domain's country code. */
  fromDomain: number
}

/**
 * Keeps `companies.country` filled in. The country of a company's open roles wins over everything but a source that
 * stated it (done in SQL), then companies still without one get the country code of their domain, so a candidate that
 * never reaches the stage of having jobs still shows up under the right country in the market-health view.
 */
export async function refreshCompanyCountries(db: ServiceClient): Promise<CountryRefresh> {
  const { data, error } = await db.rpc('refresh_company_countries')
  if (error) throw error

  const missing = await selectAll<{ id: string; domain: string }>((from, to) =>
    db.from('companies').select('id, domain').is('country', null).order('id').range(from, to),
  )
  const byCountry = new Map<string, string[]>()
  for (const c of missing) {
    const country = countryFromDomain(c.domain)
    if (country) byCountry.set(country, [...(byCountry.get(country) ?? []), c.id])
  }
  let fromDomain = 0
  for (const [country, ids] of byCountry) {
    for (const part of chunk(ids, 200)) {
      const { error: updateError } = await db.from('companies').update({ country, country_source: 'tld' }).in('id', part).is('country', null)
      if (updateError) throw updateError
      fromDomain += part.length
    }
  }
  return { fromJobs: data ?? 0, fromDomain }
}
