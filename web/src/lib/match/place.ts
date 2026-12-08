/**
 * Whether an on-site or hybrid job is somewhere a person could go to work from where they live, inside their own
 * country: the same state or province, or a metro that crosses a border (New York and New Jersey). Countries alone
 * cannot say this, so someone in Massachusetts was shown on-site jobs in Las Vegas.
 *
 * It only ever rules a job out when both places are known. A listing that names no state or city we know ("United
 * States", "Gleneagles - 5910") and a resume that names only a country both leave the job in: an unknown is not a
 * mismatch.
 *
 * Eight countries (US, CA, AU, IN, NG, GB, IE, DE) have hand-written tables below, checked by hand. Every other country
 * is read from GeoNames (`geo-data.json`, built by scripts/build-geo.mts): its regions, its cities of 15,000 people or
 * more, and which regions lie within commuting distance of each other.
 */
import geoData from './geo-data.json'

type Table = { states: Record<string, string>; cities?: Record<string, string> }

const US: Record<string, string> = {
  alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS', kentucky: 'KY',
  louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS', missouri: 'MO',
  montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'district of columbia': 'DC', 'puerto rico': 'PR',
}

/** Big US cities that listings often give with no state ("New York", "San Francisco"). Ambiguous names (Portland, Columbus, Richmond, Cambridge) are left out. */
const US_CITIES: Record<string, string> = {
  'new york': 'NY', 'new york city': 'NY', nyc: 'NY', brooklyn: 'NY', manhattan: 'NY', buffalo: 'NY', rochester: 'NY', albany: 'NY',
  'san francisco': 'CA', 'los angeles': 'CA', 'san diego': 'CA', 'san jose': 'CA', sacramento: 'CA', oakland: 'CA', 'palo alto': 'CA', 'mountain view': 'CA',
  'menlo park': 'CA', sunnyvale: 'CA', 'santa clara': 'CA', 'redwood city': 'CA', irvine: 'CA', 'santa monica': 'CA', 'bay area': 'CA', 'la jolla': 'CA',
  seattle: 'WA', bellevue: 'WA', redmond: 'WA', austin: 'TX', dallas: 'TX', houston: 'TX', 'san antonio': 'TX', plano: 'TX', 'fort worth': 'TX',
  chicago: 'IL', boston: 'MA', denver: 'CO', boulder: 'CO', atlanta: 'GA', miami: 'FL', orlando: 'FL', tampa: 'FL', jacksonville: 'FL',
  phoenix: 'AZ', tucson: 'AZ', tempe: 'AZ', 'las vegas': 'NV', philadelphia: 'PA', pittsburgh: 'PA', detroit: 'MI', minneapolis: 'MN',
  charlotte: 'NC', raleigh: 'NC', nashville: 'TN', memphis: 'TN', 'salt lake city': 'UT', baltimore: 'MD', 'st louis': 'MO', 'saint louis': 'MO',
  'kansas city': 'MO', indianapolis: 'IN', cleveland: 'OH', cincinnati: 'OH', milwaukee: 'WI', honolulu: 'HI', boise: 'ID', albuquerque: 'NM',
  'oklahoma city': 'OK', 'new orleans': 'LA', louisville: 'KY', providence: 'RI', hartford: 'CT', stamford: 'CT', 'new haven': 'CT',
}

const CA: Table = {
  states: {
    ontario: 'ON', quebec: 'QC', 'québec': 'QC', 'british columbia': 'BC', alberta: 'AB', manitoba: 'MB', saskatchewan: 'SK', 'nova scotia': 'NS',
    'new brunswick': 'NB', 'newfoundland and labrador': 'NL', newfoundland: 'NL', 'prince edward island': 'PE',
  },
  cities: {
    toronto: 'ON', ottawa: 'ON', mississauga: 'ON', waterloo: 'ON', kitchener: 'ON', hamilton: 'ON', london: 'ON', markham: 'ON', brampton: 'ON',
    vancouver: 'BC', victoria: 'BC', burnaby: 'BC', surrey: 'BC', montreal: 'QC', 'montréal': 'QC', 'quebec city': 'QC', laval: 'QC',
    calgary: 'AB', edmonton: 'AB', winnipeg: 'MB', saskatoon: 'SK', regina: 'SK', halifax: 'NS',
  },
}

const AU: Table = {
  states: {
    'new south wales': 'NSW', victoria: 'VIC', queensland: 'QLD', 'western australia': 'WA', 'south australia': 'SA', tasmania: 'TAS',
    'australian capital territory': 'ACT', 'northern territory': 'NT',
  },
  cities: { sydney: 'NSW', melbourne: 'VIC', brisbane: 'QLD', 'gold coast': 'QLD', perth: 'WA', adelaide: 'SA', hobart: 'TAS', canberra: 'ACT', darwin: 'NT', newcastle: 'NSW' },
}

const IN: Table = {
  states: {
    'andhra pradesh': 'AP', telangana: 'TS', karnataka: 'KA', 'tamil nadu': 'TN', kerala: 'KL', maharashtra: 'MH', gujarat: 'GJ', rajasthan: 'RJ',
    'madhya pradesh': 'MP', 'uttar pradesh': 'UP', delhi: 'NCR', 'new delhi': 'NCR', haryana: 'HR', punjab: 'PB', 'west bengal': 'WB', odisha: 'OD',
    bihar: 'BR', jharkhand: 'JH', chhattisgarh: 'CG', assam: 'AS', uttarakhand: 'UK', 'himachal pradesh': 'HP', goa: 'GA', 'jammu and kashmir': 'JK',
    'jammu & kashmir': 'JK', chandigarh: 'CHD', puducherry: 'PY',
  },
  cities: {
    mumbai: 'MH', 'navi mumbai': 'MH', thane: 'MH', pune: 'MH', nagpur: 'MH', nashik: 'MH', aurangabad: 'MH',
    bengaluru: 'KA', bangalore: 'KA', mysuru: 'KA', mysore: 'KA', mangaluru: 'KA', hubli: 'KA',
    hyderabad: 'TS', secunderabad: 'TS', chennai: 'TN', coimbatore: 'TN', madurai: 'TN',
    kochi: 'KL', cochin: 'KL', thiruvananthapuram: 'KL', trivandrum: 'KL', kozhikode: 'KL',
    ahmedabad: 'GJ', surat: 'GJ', vadodara: 'GJ', gandhinagar: 'GJ', rajkot: 'GJ',
    jaipur: 'RJ', jodhpur: 'RJ', udaipur: 'RJ', kota: 'RJ', indore: 'MP', bhopal: 'MP',
    lucknow: 'UP', kanpur: 'UP', agra: 'UP', varanasi: 'UP',
    delhi: 'NCR', 'new delhi': 'NCR', noida: 'NCR', 'greater noida': 'NCR', ghaziabad: 'NCR', gurgaon: 'NCR', gurugram: 'NCR', faridabad: 'NCR',
    kolkata: 'WB', howrah: 'WB', bhubaneswar: 'OD', patna: 'BR', ranchi: 'JH', jamshedpur: 'JH', raipur: 'CG', guwahati: 'AS', dehradun: 'UK',
    visakhapatnam: 'AP', vijayawada: 'AP', amritsar: 'PB', ludhiana: 'PB', chandigarh: 'CHD', mohali: 'CHD', panchkula: 'CHD',
    srinagar: 'JK', jammu: 'JK', panaji: 'GA',
  },
}

const NG: Table = {
  states: {
    lagos: 'LA', ogun: 'OG', oyo: 'OY', kano: 'KN', kaduna: 'KD', enugu: 'EN', edo: 'ED', delta: 'DE', imo: 'IM', abia: 'AB', rivers: 'RI',
    'federal capital territory': 'FC', fct: 'FC', kwara: 'KW', plateau: 'PL', 'cross river': 'CR', 'akwa ibom': 'AK', ondo: 'ON', anambra: 'AN',
    osun: 'OS', ekiti: 'EK', bayelsa: 'BY', benue: 'BE', niger: 'NI', borno: 'BO', sokoto: 'SO',
  },
  cities: {
    lagos: 'LA', ikeja: 'LA', lekki: 'LA', 'victoria island': 'LA', ikoyi: 'LA', yaba: 'LA', surulere: 'LA', abuja: 'FC', 'port harcourt': 'RI',
    ibadan: 'OY', kano: 'KN', kaduna: 'KD', enugu: 'EN', 'benin city': 'ED', warri: 'DE', owerri: 'IM', aba: 'AB', umuahia: 'AB', abeokuta: 'OG',
    ilorin: 'KW', jos: 'PL', calabar: 'CR', uyo: 'AK', akure: 'ON', onitsha: 'AN', awka: 'AN',
  },
}

/** UK regions. "England" alone is left out: it names no region, so a listing that says only that stays in. */
const GB: Table = {
  states: {
    london: 'LON', 'greater london': 'LON', 'south east': 'SE', 'south west': 'SW', 'east of england': 'EE', 'east midlands': 'EM', 'west midlands': 'WM',
    'north west': 'NW', 'north east': 'NE', yorkshire: 'YH', 'yorkshire and the humber': 'YH', scotland: 'SCT', wales: 'WLS', 'northern ireland': 'NIR',
    cymru: 'WLS',
  },
  cities: {
    croydon: 'LON', westminster: 'LON', 'canary wharf': 'LON', shoreditch: 'LON', 'city of london': 'LON',
    brighton: 'SE', oxford: 'SE', guildford: 'SE', slough: 'SE', 'milton keynes': 'SE', southampton: 'SE', portsmouth: 'SE', canterbury: 'SE', maidenhead: 'SE', woking: 'SE',
    bristol: 'SW', exeter: 'SW', plymouth: 'SW', bournemouth: 'SW', swindon: 'SW', gloucester: 'SW', cheltenham: 'SW',
    cambridge: 'EE', norwich: 'EE', ipswich: 'EE', colchester: 'EE', chelmsford: 'EE', peterborough: 'EE', luton: 'EE', watford: 'EE', stevenage: 'EE',
    nottingham: 'EM', leicester: 'EM', derby: 'EM', lincoln: 'EM', northampton: 'EM',
    birmingham: 'WM', coventry: 'WM', wolverhampton: 'WM', solihull: 'WM', stoke: 'WM',
    manchester: 'NW', liverpool: 'NW', salford: 'NW', preston: 'NW', warrington: 'NW', chester: 'NW', lancaster: 'NW',
    newcastle: 'NE', sunderland: 'NE', durham: 'NE', gateshead: 'NE', middlesbrough: 'NE',
    leeds: 'YH', sheffield: 'YH', bradford: 'YH', york: 'YH', hull: 'YH', harrogate: 'YH', wakefield: 'YH',
    edinburgh: 'SCT', glasgow: 'SCT', aberdeen: 'SCT', dundee: 'SCT', inverness: 'SCT', perth: 'SCT',
    cardiff: 'WLS', swansea: 'WLS', newport: 'WLS', belfast: 'NIR', derry: 'NIR', londonderry: 'NIR',
  },
}

const IE: Table = {
  states: {
    dublin: 'D', cork: 'CO', galway: 'G', limerick: 'LK', waterford: 'WD', kildare: 'KE', meath: 'MH', wicklow: 'WW', louth: 'LH', kilkenny: 'KK',
    kerry: 'KY', mayo: 'MO', sligo: 'SO', donegal: 'DL', clare: 'CE', tipperary: 'TA', wexford: 'WX', westmeath: 'WH', offaly: 'OY', laois: 'LS',
  },
  cities: { drogheda: 'LH', dundalk: 'LH', athlone: 'WH', tralee: 'KY', ennis: 'CE', swords: 'D', tallaght: 'D', dunlaoghaire: 'D', maynooth: 'KE', naas: 'KE', navan: 'MH', bray: 'WW' },
}

/** German states. Written in the plain-letter form text is read in (no umlauts). */
const DE: Table = {
  states: {
    'baden-wurttemberg': 'BW', 'baden wurttemberg': 'BW', bayern: 'BY', bavaria: 'BY', berlin: 'BE', brandenburg: 'BB', bremen: 'HB', hamburg: 'HH',
    hessen: 'HE', hesse: 'HE', niedersachsen: 'NI', 'lower saxony': 'NI', 'nordrhein-westfalen': 'NW', 'north rhine-westphalia': 'NW', 'north rhine westphalia': 'NW',
    'rheinland-pfalz': 'RP', 'rhineland-palatinate': 'RP', saarland: 'SL', sachsen: 'SN', saxony: 'SN', 'sachsen-anhalt': 'ST', 'saxony-anhalt': 'ST',
    'schleswig-holstein': 'SH', thuringen: 'TH', thuringia: 'TH', 'mecklenburg-vorpommern': 'MV',
  },
  cities: {
    munich: 'BY', munchen: 'BY', nuremberg: 'BY', nurnberg: 'BY', augsburg: 'BY', regensburg: 'BY', ingolstadt: 'BY', wurzburg: 'BY',
    stuttgart: 'BW', karlsruhe: 'BW', mannheim: 'BW', heidelberg: 'BW', freiburg: 'BW', ulm: 'BW', walldorf: 'BW',
    frankfurt: 'HE', wiesbaden: 'HE', darmstadt: 'HE', kassel: 'HE', offenbach: 'HE', mainz: 'RP', koblenz: 'RP', trier: 'RP', ludwigshafen: 'RP',
    cologne: 'NW', koln: 'NW', dusseldorf: 'NW', dortmund: 'NW', essen: 'NW', bonn: 'NW', bochum: 'NW', duisburg: 'NW', munster: 'NW', aachen: 'NW', bielefeld: 'NW',
    hannover: 'NI', hanover: 'NI', braunschweig: 'NI', wolfsburg: 'NI', osnabruck: 'NI', gottingen: 'NI',
    leipzig: 'SN', dresden: 'SN', chemnitz: 'SN', potsdam: 'BB', magdeburg: 'ST', halle: 'ST', erfurt: 'TH', jena: 'TH',
    kiel: 'SH', lubeck: 'SH', rostock: 'MV', schwerin: 'MV', saarbrucken: 'SL',
  },
}

const TABLES: Record<string, Table> = {
  US: { states: US, cities: US_CITIES },
  CA,
  AU,
  IN,
  NG,
  GB,
  IE,
  DE,
}

/** States that share a job market across a border: a person in one can reach the others. */
const METROS: string[][] = [
  ['US-NY', 'US-NJ', 'US-CT'],
  ['US-NJ', 'US-PA', 'US-DE'],
  ['US-DC', 'US-VA', 'US-MD'],
  ['US-MA', 'US-NH', 'US-RI'],
  ['US-KS', 'US-MO'],
  ['IN-NCR', 'IN-HR'],
  ['IN-CHD', 'IN-PB', 'IN-HR'],
  ['NG-LA', 'NG-OG'],
  ['GB-LON', 'GB-SE', 'GB-EE'],
  ['IE-D', 'IE-KE', 'IE-MH', 'IE-WW'],
  ['DE-BE', 'DE-BB'],
  ['DE-HE', 'DE-RP'],
  ['DE-HH', 'DE-SH', 'DE-NI'],
  ['DE-HB', 'DE-NI'],
  ['DE-NW', 'DE-NI'],
]

/** Countries with a hand-written table. The generated data covers the rest. */
export const PLACED_COUNTRIES = Object.keys(TABLES)

interface GeoCountry {
  a: Record<string, string>
  c: Record<string, string>
  r: Record<string, string[]>
}
const GEO = geoData as Record<string, GeoCountry>

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const SEPARATORS = /\s*(?:;|\||\/|\bor\b|\band\b|\u2022|\u00b7)\s*/i

export const normPlace = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9&\s'-]/g, ' ').replace(/\s+/g, ' ').trim()

interface Compiled {
  /** Longest names first, so "west virginia" is not read as "virginia", nor "new york" as "york". */
  states: Array<{ name: string; re: RegExp; code: string }>
  cities: Array<{ re: RegExp; code: string }>
  codes: Set<string>
}
const COMPILED: Record<string, Compiled> = Object.fromEntries(
  Object.entries(TABLES).map(([country, t]) => [
    country,
    {
      states: Object.keys(t.states)
        .sort((a, b) => b.length - a.length)
        .map((name) => ({ name, re: new RegExp(`(?<![a-z])${esc(name).replace(/ /g, '\\s+')}(?![a-z])`), code: t.states[name] })),
      cities: Object.entries(t.cities ?? {}).map(([city, code]) => ({ re: new RegExp(`(?<![a-z])${esc(city).replace(/ /g, '\\s+')}(?![a-z])`), code })),
      codes: new Set(Object.values(t.states)),
    },
  ]),
)

function inSegment(segment: string, country: string): string[] {
  const c = COMPILED[country]
  if (!c) return []
  const found = new Set<string>()
  let rest = ` ${normPlace(segment)} `
  for (const { name, re, code } of c.states) {
    if (!re.test(rest)) continue
    rest = rest.replace(re, ' ')
    // "Washington, DC" is the capital, not the state.
    if (country === 'US' && name === 'washington' && /\bd\.?c\b/i.test(segment)) continue
    found.add(`${country}-${code}`)
  }
  // "Las Vegas, NV" / "Toronto, ON": the code after a comma, in capitals as written.
  if (country === 'US' || country === 'CA' || country === 'AU') {
    for (const m of segment.matchAll(/,\s*([A-Z]{2,3})\b/g)) if (c.codes.has(m[1])) found.add(`${country}-${m[1]}`)
  }
  for (const { re, code } of c.cities) if (re.test(rest)) found.add(`${country}-${code}`)
  return [...found]
}

interface GeoIndex {
  /** Regions and cities by name, with words split on spaces so "Saint-Etienne" and "Saint Etienne" are the same. */
  names: Map<string, string>
  maxWords: number
  /** The country's own name as words ("mexico"): it is not a place, even when a region carries it too. */
  self: string
}
const GEO_INDEX = new Map<string, GeoIndex | null>()
const words = (s: string) => s.replace(/-/g, ' ').replace(/\s+/g, ' ').trim()

function geoIndex(country: string): GeoIndex | null {
  const cached = GEO_INDEX.get(country)
  if (cached !== undefined) return cached
  const g = GEO[country]
  let index: GeoIndex | null = null
  if (g) {
    const names = new Map<string, string>()
    for (const [n, code] of Object.entries(g.c)) names.set(words(n), code)
    for (const [n, code] of Object.entries(g.a)) names.set(words(n), code)
    let maxWords = 1
    for (const n of names.keys()) maxWords = Math.max(maxWords, n.split(' ').length)
    let self = ''
    try {
      self = words(normPlace(new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? ''))
    } catch {
      // An unknown code: nothing to skip.
    }
    index = { names, maxWords: Math.min(maxWords, 5), self }
  }
  GEO_INDEX.set(country, index)
  return index
}

function geoSegment(segment: string, country: string): string[] {
  const index = geoIndex(country)
  if (!index) return []
  const tokens = words(normPlace(segment)).split(' ').filter(Boolean)
  const found = new Set<string>()
  for (let i = 0; i < tokens.length; ) {
    let hit = 0
    for (let n = Math.min(index.maxWords, tokens.length - i); n >= 1 && !hit; n--) {
      const phrase = tokens.slice(i, i + n).join(' ')
      const code = index.names.get(phrase)
      if (phrase === index.self) {
        hit = n
      } else if (code) {
        found.add(`${country}-${code}`)
        hit = n
      }
    }
    i += hit || 1
  }
  return [...found]
}

const ALIASES: Record<string, string[]> = { US: ['usa', 'united states of america'], GB: ['uk', 'great britain'], AE: ['uae'], KR: ['korea'], CZ: ['czechia'] }
const COUNTRY_NAMES = new Map<string, string[]>()
/** The ways a listing writes a country, as normalized words. */
function countryNames(country: string): string[] {
  let names = COUNTRY_NAMES.get(country)
  if (!names) {
    names = [...(ALIASES[country] ?? [])]
    try {
      names.push(words(normPlace(new Intl.DisplayNames(['en'], { type: 'region' }).of(country) ?? '')))
    } catch {
      // An unknown code: no name to match.
    }
    names = names.filter((n) => n.length >= 3)
    COUNTRY_NAMES.set(country, names)
  }
  return names
}
const mentions = (text: string, country: string) => countryNames(country).some((n) => ` ${text} `.includes(` ${n} `))

/**
 * The state-level places a free-text location names within this country, or none when it names none we know.
 * `others` are the other countries the listing is for: a part of the text that names one of them ("San José, Costa Rica")
 * is about that country, so this one does not read a place out of it.
 */
export function placesIn(raw: string | null | undefined, country: string, others: readonly string[] = []): string[] {
  const code = country.toUpperCase()
  if (!raw) return []
  const hand = !!COMPILED[code]
  if (!hand && !GEO[code]) return []
  const foreign = others.map((c) => c.toUpperCase()).filter((c) => c !== code)
  const found = new Set<string>()
  for (const part of raw.split(SEPARATORS)) {
    if (foreign.length) {
      const text = words(normPlace(part))
      if (!mentions(text, code) && foreign.some((c) => mentions(text, c))) continue
    }
    for (const p of hand ? inSegment(part, code) : geoSegment(part, code)) found.add(p)
  }
  return [...found]
}

/** The places a person in these places can reach: their own, and any that share a job market with it. */
export function reachableFrom(places: readonly string[]): Set<string> {
  const out = new Set(places)
  // Read from the original places only, so New Jersey does not chain New York to Pennsylvania.
  for (const metro of METROS) if (metro.some((p) => places.includes(p))) for (const p of metro) out.add(p)
  // Elsewhere, the regions with a city within commuting distance of one of theirs.
  for (const place of places) {
    const dash = place.indexOf('-')
    for (const near of GEO[place.slice(0, dash)]?.r[place.slice(dash + 1)] ?? []) out.add(`${place.slice(0, dash)}-${near}`)
  }
  return out
}

/**
 * Whether a job is in a place this person can reach from home. True when either side cannot be placed. `home` is where
 * they live (from `placesIn` on their resume location); an empty list turns the rule off.
 */
export function reachableByLocation(jobLocation: string | null | undefined, jobCountries: readonly string[], homeCountry: string, home: readonly string[], elsewhereWanted: readonly string[] = []): boolean {
  if (!home.length) return true
  const countries = jobCountries.map((c) => c.toUpperCase())
  // A job that does not touch their country is for the country rule; one that also lists a country they would move to is open.
  if (!countries.includes(homeCountry)) return true
  if (countries.some((c) => c !== homeCountry && elsewhereWanted.includes(c))) return true
  const places = placesIn(jobLocation, homeCountry)
  if (!places.length) return true
  const reach = reachableFrom(home)
  return places.some((p) => reach.has(p))
}

/**
 * The places a listing names, as stored in `job_places` for the shortlist: every place we can read in each country it
 * lists. Empty when it names none we know (a job like that is never ruled out by place).
 */
export function jobPlaces(location: string | null | undefined, countries: readonly string[]): string[] {
  const found = new Set<string>()
  for (const country of countries) for (const place of placesIn(location, country, countries)) found.add(place)
  return [...found]
}
