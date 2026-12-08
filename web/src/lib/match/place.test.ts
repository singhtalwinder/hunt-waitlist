import { describe, expect, it } from 'vitest'
import { emptyProfile, defaultPreferences } from '@/lib/candidate/profile'
import { jobPlaces, placesIn, reachableByLocation, reachableFrom } from './place'
import { passesHardFilters, type MatchableJob } from './score'
import { candidateSignals } from './signals'

describe('placesIn', () => {
  it('reads a US state from a code or a name', () => {
    expect(placesIn('Las Vegas, NV', 'US')).toEqual(['US-NV'])
    expect(placesIn('Boston, Massachusetts, United States', 'US')).toEqual(['US-MA'])
    expect(placesIn('Ayer, MA', 'US')).toEqual(['US-MA'])
    expect(placesIn('La Jolla, CA, USA', 'US')).toEqual(['US-CA'])
    expect(placesIn('New York', 'US')).toEqual(['US-NY'])
    expect(placesIn('San Francisco; Austin', 'US').sort()).toEqual(['US-CA', 'US-TX'])
  })
  it('does not read West Virginia as Virginia or Washington, DC as the state', () => {
    expect(placesIn('Charleston, West Virginia', 'US')).toEqual(['US-WV'])
    expect(placesIn('Washington, DC', 'US')).toEqual(['US-DC'])
    expect(placesIn('Seattle, Washington', 'US')).toEqual(['US-WA'])
  })
  it('reads each place of a multi-location listing', () => {
    expect(placesIn('Gilbert, AZ; Denver, CO; Sandy, UT', 'US').sort()).toEqual(['US-AZ', 'US-CO', 'US-UT'])
  })
  it('says nothing when the text names no place it knows', () => {
    expect(placesIn('United States', 'US')).toEqual([])
    expect(placesIn('Gleneagles - 5910', 'US')).toEqual([])
    expect(placesIn('Remote', 'US')).toEqual([])
  })
  it('places cities in India and Nigeria, where listings often name only a city', () => {
    expect(placesIn('Mumbai, India', 'IN')).toEqual(['IN-MH'])
    expect(placesIn('Bengaluru, Karnataka, India', 'IN')).toEqual(['IN-KA'])
    expect(placesIn('Gurugram', 'IN')).toEqual(['IN-NCR'])
    expect(placesIn('Lekki, Lagos', 'NG')).toEqual(['NG-LA'])
    expect(placesIn('Toronto, ON', 'CA')).toEqual(['CA-ON'])
  })
  it('places the UK, Ireland and Germany by region, state or city', () => {
    expect(placesIn('Manchester, England', 'GB')).toEqual(['GB-NW'])
    expect(placesIn('London, UK', 'GB')).toEqual(['GB-LON'])
    expect(placesIn('Edinburgh', 'GB')).toEqual(['GB-SCT'])
    expect(placesIn('England', 'GB')).toEqual([])
    expect(placesIn('Cork, Ireland', 'IE')).toEqual(['IE-CO'])
    expect(placesIn('Munich, Germany', 'DE')).toEqual(['DE-BY'])
    expect(placesIn('München', 'DE')).toEqual(['DE-BY'])
    expect(placesIn('Baden-Württemberg', 'DE')).toEqual(['DE-BW'])
    expect(placesIn('Frankfurt am Main; Berlin', 'DE').sort()).toEqual(['DE-BE', 'DE-HE'])
    expect(placesIn('Sachsen-Anhalt', 'DE')).toEqual(['DE-ST'])
  })
  it('reads countries with no hand-written table from the generated data', () => {
    expect(placesIn('Paris, France', 'FR')).toEqual(['FR-11'])
    expect(placesIn('Lyon', 'FR')).toEqual(['FR-84'])
    expect(placesIn('Nice, Provence-Alpes-Côte d\'Azur, France', 'FR')).toEqual(['FR-93'])
    expect(placesIn('Saint-Etienne', 'FR')).toEqual(placesIn('Saint Etienne', 'FR'))
    expect(placesIn('Amsterdam; Rotterdam', 'NL').sort()).toEqual(['NL-07', 'NL-11'])
    expect(placesIn('São Paulo, SP, Brazil', 'BR')).toEqual(['BR-27'])
    expect(placesIn('Milano', 'IT').length).toBe(1)
    expect(placesIn('Madrid', 'ES')).toEqual(placesIn('Madrid, Spain', 'ES'))
    expect(placesIn('Zürich, Switzerland', 'CH')).toEqual(placesIn('Zurich', 'CH'))
  })
  it('does not take a country or a remote listing for a place', () => {
    expect(placesIn('France', 'FR')).toEqual([])
    expect(placesIn('Remote - Spain', 'ES')).toEqual([])
    expect(placesIn('Mexico', 'MX')).toEqual([])
    expect(placesIn('Mexico City, Mexico', 'MX')).toEqual(['MX-09'])
    expect(placesIn('Singapore', 'SG')).toEqual([])
    expect(placesIn('Atlantis', 'FR')).toEqual([])
  })
  it('reads nothing out of a part that names another country the listing is for', () => {
    expect(placesIn('San José, Costa Rica', 'BR', ['BR', 'CR'])).toEqual([])
    expect(placesIn('San José, Costa Rica', 'BR')).toEqual(['BR-11'])
    expect(placesIn('Lebanon, Pennsylvania, United States', 'LB', ['LB', 'US'])).toEqual([])
    expect(placesIn('Toronto, Canada; Boston, USA', 'CA', ['CA', 'US'])).toEqual(['CA-ON'])
    expect(placesIn('Toronto, Canada; Boston, USA', 'US', ['CA', 'US'])).toEqual(['US-MA'])
  })
})

describe('reachableFrom', () => {
  it('uses commuting distance between regions where there is no hand-written group', () => {
    expect(reachableFrom(['FR-11']).has('FR-11')).toBe(true)
    expect(reachableFrom(['NL-07']).has('NL-11')).toBe(true)
    expect(reachableFrom(['FR-11']).has('FR-93')).toBe(false)
  })
  it('adds the states that share a job market and does not chain them', () => {
    expect([...reachableFrom(['US-NY'])].sort()).toEqual(['US-CT', 'US-NJ', 'US-NY'])
    expect(reachableFrom(['GB-LON']).has('GB-SE')).toBe(true)
    expect(reachableFrom(['GB-LON']).has('GB-SCT')).toBe(false)
    expect(reachableFrom(['US-NY']).has('US-PA')).toBe(false)
    expect(reachableFrom(['US-CA']).has('US-NV')).toBe(false)
  })
})

describe('reachableByLocation', () => {
  const ma = ['US-MA']
  it('keeps a job in their state or metro and drops one in another', () => {
    expect(reachableByLocation('Boston, MA', ['US'], 'US', ma)).toBe(true)
    expect(reachableByLocation('Nashua, NH', ['US'], 'US', ma)).toBe(true)
    expect(reachableByLocation('Las Vegas, NV', ['US'], 'US', ma)).toBe(false)
    expect(reachableByLocation('Gilbert, AZ; Boston, MA', ['US'], 'US', ma)).toBe(true)
  })
  it('leaves a job in when either side cannot be placed, or it is in another country', () => {
    expect(reachableByLocation('United States', ['US'], 'US', ma)).toBe(true)
    expect(reachableByLocation('Las Vegas, NV', ['US'], 'US', [])).toBe(true)
    expect(reachableByLocation('Toronto, ON', ['CA'], 'US', ma)).toBe(true)
  })
  it('leaves a job in when it also lists a country they would move to', () => {
    expect(reachableByLocation('Las Vegas, NV; London', ['US', 'GB'], 'US', ma, ['GB'])).toBe(true)
  })
})

describe('the on-site rule in the hard filters', () => {
  const profile = { ...emptyProfile(), roleFamilies: ['sales' as const] }
  const prefs = { ...defaultPreferences(profile), workCountries: ['US'], regions: ['us' as const] }
  const job = (over: Partial<MatchableJob>): MatchableJob => ({
    id: 'j', title: 'Sales Manager', company_id: 'c', role_family: 'sales', seniority: null, skills: [], regions: ['us'], remote_scope: null,
    workplace: 'onsite', countries: ['US'], employment_type: null, salary_min: null, salary_max: null, salary_currency: null, location_raw: 'Las Vegas, NV', ...over,
  })
  const who = (over: { relocation?: string | null; location?: string } = {}) =>
    candidateSignals({ languages: [], homeCountry: 'US', sponsorship: null, location: over.location ?? 'Ayer, MA', relocation: over.relocation === undefined ? 'no' : over.relocation })

  it('drops an office job in another state for someone who would stay, but not a remote one', () => {
    expect(passesHardFilters(job({}), prefs, undefined, who())).toBe(false)
    expect(passesHardFilters(job({ workplace: 'hybrid' }), prefs, undefined, who())).toBe(false)
    expect(passesHardFilters(job({ workplace: 'remote', remote_scope: 'us' }), prefs, undefined, who())).toBe(true)
    expect(passesHardFilters(job({ location_raw: 'Boston, MA' }), prefs, undefined, who())).toBe(true)
  })
  it('is off for someone who would move within the country, or whose resume names no place', () => {
    expect(passesHardFilters(job({}), prefs, undefined, who({ relocation: 'country' }))).toBe(true)
    expect(passesHardFilters(job({}), prefs, undefined, who({ location: 'United States' }))).toBe(true)
    // Someone who never said is not cut off from it; it just cannot be a strong match.
    expect(passesHardFilters(job({}), prefs, undefined, who({ relocation: null }))).toBe(true)
  })
})

describe('jobPlaces', () => {
  it('reads each place in each country a listing names, and is empty when it names none', () => {
    expect(jobPlaces('Boston, MA; London, UK', ['US', 'GB']).sort()).toEqual(['GB-LON', 'US-MA'])
    expect(jobPlaces('United States', ['US'])).toEqual([])
    expect(jobPlaces('Paris', ['FR'])).toEqual(['FR-11'])
    expect(jobPlaces('Remote - France', ['FR'])).toEqual([])
    expect(jobPlaces(null, ['US'])).toEqual([])
  })
})
