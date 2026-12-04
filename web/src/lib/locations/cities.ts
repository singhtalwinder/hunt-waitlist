/**
 * Canonical cities for the location pages. Job locations are free text ("New York, NY, United States",
 * "San Francisco; New York City", "Bengaluru"), so each city lists the spellings that mean it, including
 * suburbs that belong to the same job market. Matching is on the first part of each location segment, so
 * "North Chicago" never counts as Chicago.
 */

export interface City {
  slug: string
  name: string
  /** ISO country code. A job only matches when its countries include this (or it has none). */
  country: string
  /**
   * Lowercase, accent-free spellings. A [alias, pattern] pair means the alias only counts when the whole
   * segment also matches the pattern ("Cambridge, MA" yes, "Cambridge, UK" no).
   */
  aliases: (string | [string, RegExp])[]
}

const MA = /\b(ma|massachusetts)\b/
const VA = /\b(va|virginia)\b/
const CA_STATE = /\b(ca|california)\b/
const WA = /\b(wa|washington)\b/
const TX = /\b(tx|texas)\b/
const DC = /\b(dc|d\.c\.|district of columbia)\b/

export const CITIES: City[] = [
  // United States
  { slug: 'new-york', name: 'New York', country: 'US', aliases: ['new york', 'new york city', 'nyc', 'brooklyn', 'manhattan', 'queens', 'long island city', 'new york metro'] },
  { slug: 'san-francisco', name: 'San Francisco', country: 'US', aliases: ['san francisco', 'san francisco bay', 'san francisco bay area', 'bay area', 'south san francisco', 'sf', 'oakland', 'berkeley', 'emeryville'] },
  {
    slug: 'silicon-valley',
    name: 'Silicon Valley',
    country: 'US',
    aliases: [
      'silicon valley', 'san jose', 'santa clara', 'mountain view', 'sunnyvale', 'palo alto', 'menlo park', 'redwood city', 'san mateo',
      'foster city', 'fremont', 'san carlos', 'cupertino', 'milpitas', 'los gatos', 'campbell', 'los altos', 'belmont', 'burlingame',
    ],
  },
  { slug: 'san-jose', name: 'San Jose', country: 'US', aliases: ['san jose'] },
  {
    slug: 'los-angeles',
    name: 'Los Angeles',
    country: 'US',
    aliases: ['los angeles', 'la', 'santa monica', 'culver city', 'el segundo', 'burbank', 'universal city', 'venice', 'playa vista', ['long beach', CA_STATE], ['pasadena', CA_STATE]],
  },
  { slug: 'seattle', name: 'Seattle', country: 'US', aliases: ['seattle', ['bellevue', WA], 'redmond', ['kirkland', WA]] },
  { slug: 'austin', name: 'Austin', country: 'US', aliases: ['austin', 'round rock'] },
  { slug: 'chicago', name: 'Chicago', country: 'US', aliases: ['chicago'] },
  { slug: 'boston', name: 'Boston', country: 'US', aliases: ['boston', ['cambridge', MA], ['somerville', MA], ['waltham', MA], ['needham', MA], ['burlington', MA]] },
  {
    slug: 'washington-dc',
    name: 'Washington, DC',
    country: 'US',
    aliases: [['washington', DC], 'washington dc', 'washington d.c.', 'dc', ['arlington', VA], ['reston', VA], ['mclean', VA], ['herndon', VA], ['chantilly', VA], 'bethesda'],
  },
  { slug: 'denver', name: 'Denver', country: 'US', aliases: ['denver', 'boulder'] },
  { slug: 'atlanta', name: 'Atlanta', country: 'US', aliases: ['atlanta'] },
  { slug: 'dallas', name: 'Dallas', country: 'US', aliases: ['dallas', ['plano', TX], ['irving', TX], ['fort worth', TX], 'frisco'] },
  { slug: 'houston', name: 'Houston', country: 'US', aliases: ['houston'] },
  { slug: 'miami', name: 'Miami', country: 'US', aliases: ['miami', 'fort lauderdale'] },
  { slug: 'san-diego', name: 'San Diego', country: 'US', aliases: ['san diego'] },
  { slug: 'phoenix', name: 'Phoenix', country: 'US', aliases: ['phoenix', 'scottsdale', 'tempe', 'chandler'] },
  { slug: 'philadelphia', name: 'Philadelphia', country: 'US', aliases: ['philadelphia'] },
  { slug: 'charlotte', name: 'Charlotte', country: 'US', aliases: ['charlotte'] },
  { slug: 'raleigh-durham', name: 'Raleigh-Durham', country: 'US', aliases: ['raleigh', 'durham', 'cary', 'morrisville', 'research triangle park'] },
  { slug: 'pittsburgh', name: 'Pittsburgh', country: 'US', aliases: ['pittsburgh'] },
  { slug: 'minneapolis', name: 'Minneapolis', country: 'US', aliases: ['minneapolis', 'saint paul', 'st. paul'] },
  { slug: 'detroit', name: 'Detroit', country: 'US', aliases: ['detroit', 'ann arbor'] },
  { slug: 'salt-lake-city', name: 'Salt Lake City', country: 'US', aliases: ['salt lake city', 'lehi', 'draper', 'lindon', 'american fork'] },
  { slug: 'nashville', name: 'Nashville', country: 'US', aliases: ['nashville'] },
  { slug: 'portland', name: 'Portland', country: 'US', aliases: [['portland', /\b(or|oregon)\b/], 'beaverton'] },
  { slug: 'las-vegas', name: 'Las Vegas', country: 'US', aliases: ['las vegas'] },
  { slug: 'tampa', name: 'Tampa', country: 'US', aliases: ['tampa'] },
  { slug: 'orlando', name: 'Orlando', country: 'US', aliases: ['orlando'] },
  { slug: 'san-antonio', name: 'San Antonio', country: 'US', aliases: ['san antonio'] },
  { slug: 'indianapolis', name: 'Indianapolis', country: 'US', aliases: ['indianapolis'] },
  { slug: 'sacramento', name: 'Sacramento', country: 'US', aliases: ['sacramento'] },
  { slug: 'st-louis', name: 'St. Louis', country: 'US', aliases: ['st. louis', 'st louis', 'saint louis'] },
  { slug: 'kansas-city', name: 'Kansas City', country: 'US', aliases: ['kansas city'] },
  { slug: 'columbus', name: 'Columbus', country: 'US', aliases: [['columbus', /\b(oh|ohio)\b/]] },

  // United Kingdom and Ireland
  { slug: 'london', name: 'London', country: 'GB', aliases: ['london', 'greater london'] },
  { slug: 'manchester', name: 'Manchester', country: 'GB', aliases: ['manchester'] },
  { slug: 'birmingham', name: 'Birmingham', country: 'GB', aliases: ['birmingham'] },
  { slug: 'bristol', name: 'Bristol', country: 'GB', aliases: ['bristol'] },
  { slug: 'leeds', name: 'Leeds', country: 'GB', aliases: ['leeds'] },
  { slug: 'edinburgh', name: 'Edinburgh', country: 'GB', aliases: ['edinburgh'] },
  { slug: 'glasgow', name: 'Glasgow', country: 'GB', aliases: ['glasgow'] },
  { slug: 'cambridge-uk', name: 'Cambridge, UK', country: 'GB', aliases: ['cambridge'] },
  { slug: 'dublin', name: 'Dublin', country: 'IE', aliases: ['dublin'] },

  // Europe
  { slug: 'paris', name: 'Paris', country: 'FR', aliases: ['paris', 'boulogne-billancourt', 'courbevoie', 'issy-les-moulineaux', 'levallois-perret', 'la defense', 'puteaux', 'nanterre'] },
  { slug: 'lyon', name: 'Lyon', country: 'FR', aliases: ['lyon'] },
  { slug: 'toulouse', name: 'Toulouse', country: 'FR', aliases: ['toulouse', 'colomiers', 'blagnac'] },
  { slug: 'nantes', name: 'Nantes', country: 'FR', aliases: ['nantes'] },
  { slug: 'bordeaux', name: 'Bordeaux', country: 'FR', aliases: ['bordeaux'] },
  { slug: 'berlin', name: 'Berlin', country: 'DE', aliases: ['berlin'] },
  { slug: 'munich', name: 'Munich', country: 'DE', aliases: ['munich', 'munchen'] },
  { slug: 'hamburg', name: 'Hamburg', country: 'DE', aliases: ['hamburg'] },
  { slug: 'frankfurt', name: 'Frankfurt', country: 'DE', aliases: ['frankfurt', 'frankfurt am main'] },
  { slug: 'cologne', name: 'Cologne', country: 'DE', aliases: ['cologne', 'koln'] },
  { slug: 'amsterdam', name: 'Amsterdam', country: 'NL', aliases: ['amsterdam'] },
  { slug: 'madrid', name: 'Madrid', country: 'ES', aliases: ['madrid'] },
  { slug: 'barcelona', name: 'Barcelona', country: 'ES', aliases: ['barcelona'] },
  { slug: 'lisbon', name: 'Lisbon', country: 'PT', aliases: ['lisbon', 'lisboa'] },
  { slug: 'stockholm', name: 'Stockholm', country: 'SE', aliases: ['stockholm'] },
  { slug: 'copenhagen', name: 'Copenhagen', country: 'DK', aliases: ['copenhagen', 'kobenhavn'] },
  { slug: 'oslo', name: 'Oslo', country: 'NO', aliases: ['oslo'] },
  { slug: 'helsinki', name: 'Helsinki', country: 'FI', aliases: ['helsinki', 'espoo'] },
  { slug: 'warsaw', name: 'Warsaw', country: 'PL', aliases: ['warsaw', 'warszawa'] },
  { slug: 'krakow', name: 'Krakow', country: 'PL', aliases: ['krakow'] },
  { slug: 'prague', name: 'Prague', country: 'CZ', aliases: ['prague', 'praha'] },
  { slug: 'vienna', name: 'Vienna', country: 'AT', aliases: ['vienna', 'wien'] },
  { slug: 'budapest', name: 'Budapest', country: 'HU', aliases: ['budapest'] },
  { slug: 'bucharest', name: 'Bucharest', country: 'RO', aliases: ['bucharest'] },
  { slug: 'sofia', name: 'Sofia', country: 'BG', aliases: ['sofia'] },
  { slug: 'brussels', name: 'Brussels', country: 'BE', aliases: ['brussels', 'bruxelles'] },
  { slug: 'zurich', name: 'Zurich', country: 'CH', aliases: ['zurich'] },
  { slug: 'milan', name: 'Milan', country: 'IT', aliases: ['milan', 'milano'] },
  { slug: 'rome', name: 'Rome', country: 'IT', aliases: ['rome', 'roma'] },
  { slug: 'tallinn', name: 'Tallinn', country: 'EE', aliases: ['tallinn'] },

  // Canada
  { slug: 'toronto', name: 'Toronto', country: 'CA', aliases: ['toronto', 'mississauga', 'markham'] },
  { slug: 'montreal', name: 'Montreal', country: 'CA', aliases: ['montreal'] },
  { slug: 'vancouver', name: 'Vancouver', country: 'CA', aliases: ['vancouver', 'burnaby'] },
  { slug: 'ottawa', name: 'Ottawa', country: 'CA', aliases: ['ottawa'] },
  { slug: 'calgary', name: 'Calgary', country: 'CA', aliases: ['calgary'] },

  // India
  { slug: 'bengaluru', name: 'Bengaluru', country: 'IN', aliases: ['bengaluru', 'bangalore'] },
  { slug: 'hyderabad', name: 'Hyderabad', country: 'IN', aliases: ['hyderabad'] },
  { slug: 'mumbai', name: 'Mumbai', country: 'IN', aliases: ['mumbai', 'navi mumbai'] },
  { slug: 'pune', name: 'Pune', country: 'IN', aliases: ['pune'] },
  { slug: 'chennai', name: 'Chennai', country: 'IN', aliases: ['chennai'] },
  { slug: 'gurugram', name: 'Gurugram', country: 'IN', aliases: ['gurugram', 'gurgaon'] },
  { slug: 'delhi', name: 'Delhi', country: 'IN', aliases: ['delhi', 'new delhi', 'noida'] },

  // Asia-Pacific, Middle East, Latin America
  { slug: 'singapore', name: 'Singapore', country: 'SG', aliases: ['singapore'] },
  { slug: 'tokyo', name: 'Tokyo', country: 'JP', aliases: ['tokyo'] },
  { slug: 'sydney', name: 'Sydney', country: 'AU', aliases: ['sydney'] },
  { slug: 'melbourne', name: 'Melbourne', country: 'AU', aliases: ['melbourne'] },
  { slug: 'brisbane', name: 'Brisbane', country: 'AU', aliases: ['brisbane'] },
  { slug: 'perth', name: 'Perth', country: 'AU', aliases: ['perth'] },
  { slug: 'hong-kong', name: 'Hong Kong', country: 'HK', aliases: ['hong kong'] },
  { slug: 'seoul', name: 'Seoul', country: 'KR', aliases: ['seoul'] },
  { slug: 'shanghai', name: 'Shanghai', country: 'CN', aliases: ['shanghai'] },
  { slug: 'shenzhen', name: 'Shenzhen', country: 'CN', aliases: ['shenzhen'] },
  { slug: 'taipei', name: 'Taipei', country: 'TW', aliases: ['taipei'] },
  { slug: 'kuala-lumpur', name: 'Kuala Lumpur', country: 'MY', aliases: ['kuala lumpur'] },
  { slug: 'dubai', name: 'Dubai', country: 'AE', aliases: ['dubai'] },
  { slug: 'abu-dhabi', name: 'Abu Dhabi', country: 'AE', aliases: ['abu dhabi'] },
  { slug: 'riyadh', name: 'Riyadh', country: 'SA', aliases: ['riyadh'] },
  { slug: 'tel-aviv', name: 'Tel Aviv', country: 'IL', aliases: ['tel aviv', 'tel aviv-yafo', 'herzliya'] },
  { slug: 'sao-paulo', name: 'São Paulo', country: 'BR', aliases: ['sao paulo'] },
  { slug: 'mexico-city', name: 'Mexico City', country: 'MX', aliases: ['mexico city', 'ciudad de mexico', 'cdmx'] },

  // More of India
  { slug: 'kolkata', name: 'Kolkata', country: 'IN', aliases: ['kolkata', 'calcutta'] },
  { slug: 'ahmedabad', name: 'Ahmedabad', country: 'IN', aliases: ['ahmedabad', 'gandhinagar'] },
  { slug: 'kochi', name: 'Kochi', country: 'IN', aliases: ['kochi', 'cochin', 'thiruvananthapuram', 'trivandrum'] },
  { slug: 'jaipur', name: 'Jaipur', country: 'IN', aliases: ['jaipur'] },
  // East Asia
  { slug: 'osaka', name: 'Osaka', country: 'JP', aliases: ['osaka', 'kobe', 'kyoto'] },
  { slug: 'nagoya', name: 'Nagoya', country: 'JP', aliases: ['nagoya'] },
  { slug: 'fukuoka', name: 'Fukuoka', country: 'JP', aliases: ['fukuoka'] },
  { slug: 'busan', name: 'Busan', country: 'KR', aliases: ['busan', 'pusan'] },
  { slug: 'pangyo', name: 'Pangyo', country: 'KR', aliases: ['pangyo', 'seongnam', 'bundang'] },
  { slug: 'beijing', name: 'Beijing', country: 'CN', aliases: ['beijing', 'peking'] },
  { slug: 'hangzhou', name: 'Hangzhou', country: 'CN', aliases: ['hangzhou'] },
  { slug: 'guangzhou', name: 'Guangzhou', country: 'CN', aliases: ['guangzhou', 'canton'] },
  { slug: 'chengdu', name: 'Chengdu', country: 'CN', aliases: ['chengdu'] },
  { slug: 'hsinchu', name: 'Hsinchu', country: 'TW', aliases: ['hsinchu'] },
  { slug: 'taichung', name: 'Taichung', country: 'TW', aliases: ['taichung'] },
  // Southeast Asia
  { slug: 'jakarta', name: 'Jakarta', country: 'ID', aliases: ['jakarta', 'south jakarta', 'central jakarta', 'tangerang'] },
  { slug: 'bangkok', name: 'Bangkok', country: 'TH', aliases: ['bangkok', 'krung thep'] },
  { slug: 'ho-chi-minh-city', name: 'Ho Chi Minh City', country: 'VN', aliases: ['ho chi minh', 'ho chi minh city', 'saigon', 'hcmc'] },
  { slug: 'hanoi', name: 'Hanoi', country: 'VN', aliases: ['hanoi', 'ha noi'] },
  { slug: 'manila', name: 'Manila', country: 'PH', aliases: ['manila', 'metro manila', 'makati', 'taguig', 'bonifacio global city', 'pasig', 'quezon city', 'mandaluyong'] },
  { slug: 'cebu', name: 'Cebu', country: 'PH', aliases: ['cebu', 'cebu city'] },
  { slug: 'penang', name: 'Penang', country: 'MY', aliases: ['penang', 'george town', 'bayan lepas'] },
  // South Asia
  { slug: 'karachi', name: 'Karachi', country: 'PK', aliases: ['karachi'] },
  { slug: 'lahore', name: 'Lahore', country: 'PK', aliases: ['lahore'] },
  { slug: 'islamabad', name: 'Islamabad', country: 'PK', aliases: ['islamabad', 'rawalpindi'] },
  { slug: 'dhaka', name: 'Dhaka', country: 'BD', aliases: ['dhaka'] },
  { slug: 'colombo', name: 'Colombo', country: 'LK', aliases: ['colombo'] },
  // Oceania
  { slug: 'auckland', name: 'Auckland', country: 'NZ', aliases: ['auckland'] },
  { slug: 'wellington', name: 'Wellington', country: 'NZ', aliases: ['wellington'] },
  // Latin America
  { slug: 'buenos-aires', name: 'Buenos Aires', country: 'AR', aliases: ['buenos aires', 'caba', 'ciudad autonoma de buenos aires'] },
  { slug: 'bogota', name: 'Bogotá', country: 'CO', aliases: ['bogota', 'bogota d.c.', 'medellin'] },
  { slug: 'santiago', name: 'Santiago', country: 'CL', aliases: ['santiago', 'santiago de chile'] },
  { slug: 'lima', name: 'Lima', country: 'PE', aliases: ['lima'] },
  { slug: 'guadalajara', name: 'Guadalajara', country: 'MX', aliases: ['guadalajara', 'zapopan'] },
  { slug: 'monterrey', name: 'Monterrey', country: 'MX', aliases: ['monterrey', 'san pedro garza garcia'] },
  { slug: 'rio-de-janeiro', name: 'Rio de Janeiro', country: 'BR', aliases: ['rio de janeiro', 'rio'] },
  { slug: 'montevideo', name: 'Montevideo', country: 'UY', aliases: ['montevideo'] },
  // Middle East, Turkey and Africa
  { slug: 'istanbul', name: 'Istanbul', country: 'TR', aliases: ['istanbul'] },
  { slug: 'doha', name: 'Doha', country: 'QA', aliases: ['doha'] },
  { slug: 'jeddah', name: 'Jeddah', country: 'SA', aliases: ['jeddah'] },
  { slug: 'cairo', name: 'Cairo', country: 'EG', aliases: ['cairo', 'giza', 'new cairo'] },
  { slug: 'lagos', name: 'Lagos', country: 'NG', aliases: ['lagos', 'victoria island', 'lekki'] },
  { slug: 'nairobi', name: 'Nairobi', country: 'KE', aliases: ['nairobi'] },
  { slug: 'cape-town', name: 'Cape Town', country: 'ZA', aliases: ['cape town'] },
  { slug: 'johannesburg', name: 'Johannesburg', country: 'ZA', aliases: ['johannesburg', 'sandton', 'midrand', 'pretoria'] },
  { slug: 'casablanca', name: 'Casablanca', country: 'MA', aliases: ['casablanca', 'rabat'] },
  // Canada
  { slug: 'edmonton', name: 'Edmonton', country: 'CA', aliases: ['edmonton'] },
  { slug: 'waterloo', name: 'Waterloo', country: 'CA', aliases: ['waterloo', 'kitchener', 'kitchener-waterloo'] },
]

export const CITY_BY_SLUG = new Map(CITIES.map((c) => [c.slug, c]))

interface AliasEntry {
  city: City
  requires: RegExp | null
}

const ALIASES = (() => {
  const map = new Map<string, AliasEntry[]>()
  for (const city of CITIES) {
    for (const a of city.aliases) {
      const [alias, requires] = typeof a === 'string' ? [a, null] : a
      const list = map.get(alias) ?? []
      list.push({ city, requires })
      map.set(alias, list)
    }
  }
  return map
})()

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** "Greater Boston Area" -> "boston", "New York Metropolitan Area" -> "new york". */
const headOf = (segment: string) =>
  segment
    .split(',')[0]
    .replace(/^greater\s+/, '')
    .replace(/\s+(metropolitan area|metro area|metro|area)$/, '')
    .trim()

/**
 * The cities a job's free-text location refers to, as city slugs. Several cities can match
 * ("San Francisco; New York"). A city only matches when the job's countries include its country,
 * which keeps "Birmingham, AL" out of Birmingham, UK; with no countries known, that check is skipped.
 */
export function citiesFromLocation(raw: string | null | undefined, countries: readonly string[] = []): string[] {
  if (!raw) return []
  const found = new Set<string>()
  for (const part of raw.split(/\s*[;|/]\s*/)) {
    const segment = normalize(part)
    if (!segment) continue
    for (const { city, requires } of ALIASES.get(headOf(segment)) ?? []) {
      if (countries.length && !countries.includes(city.country)) continue
      if (requires && !requires.test(segment)) continue
      found.add(city.slug)
    }
  }
  return [...found]
}
