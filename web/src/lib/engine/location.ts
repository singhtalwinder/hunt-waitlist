import { COUNTRIES } from '../candidate/countries'
import type { Workplace } from './types'

/** 'other' is everywhere outside the US, UK and Europe (Canada, India, Australia, Brazil, the UAE and so on). */
export type MarketRegion = 'us' | 'uk' | 'eu' | 'other'

export function isMarketRegion(value: string | null | undefined): value is MarketRegion {
  return value === 'us' || value === 'uk' || value === 'eu' || value === 'other'
}

/** ISO country the company is in: HQ first, then the stored country. */
export function companyCountry(company: { hq_country?: string | null; country?: string | null }): string | null {
  for (const raw of [company.hq_country, company.country]) {
    const code = (raw ?? '').trim().toUpperCase()
    if (code && regionForCountry(code)) return code
  }
  return null
}

/** Listing locations that name no place ("HQ", "Office", blank). Enrichment fills these from the company. */
export function isPlaceholderLocation(raw: string | null | undefined): boolean {
  const text = (raw ?? '').trim()
  return !text || /^(hq|headquarters|head office|office|n\/?a|tbd|none|unknown|-)$/i.test(text)
}

/** The company's home market: stored region first, then HQ / country if we only have those. */
export function companyMarketRegion(company: {
  region?: string | null
  hq_country?: string | null
  country?: string | null
}): MarketRegion | null {
  if (isMarketRegion(company.region)) return company.region
  if (company.hq_country) {
    const fromHq = regionForCountry(company.hq_country)
    if (fromHq) return fromHq
  }
  return company.country ? regionForCountry(company.country) : null
}

export type RemoteScope = 'us' | 'uk' | 'eu' | 'global' | 'other'

/** EU member states plus the EEA and Switzerland: European employers hire across all of them. */
const EU_CODES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU',
  'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'NO', 'IS', 'LI', 'CH',
])

const COUNTRY_CODES = new Set(COUNTRIES.map((c) => c.id))

/** Any real country belongs to a region; only codes that aren't countries at all return null. */
export function regionForCountry(code: string): MarketRegion | null {
  const c = code.toUpperCase()
  if (c === 'US') return 'us'
  if (c === 'GB' || c === 'UK') return 'uk'
  if (EU_CODES.has(c)) return 'eu'
  return COUNTRY_CODES.has(c) ? 'other' : null
}

export type RegionCounts = Partial<Record<string, number>>

/**
 * Extra evaluation priority for a candidate in a region we have too few companies in. The US is never
 * boosted: it already dominates the index. Unknown is not boosted either (that would just promote boards
 * we haven't placed yet). Europe and the rest of the world ('other', which includes Asia) are.
 */
export function regionBoost(region: string | null | undefined, active: RegionCounts): number {
  if (region !== 'eu' && region !== 'other') return 0
  const total = Object.values(active).reduce<number>((n, v) => n + (v ?? 0), 0)
  if (total < 50) return 2
  const share = (active[region] ?? 0) / total
  if (share < 0.12) return 4
  if (share < 0.2) return 2
  return 0
}

const COUNTRY_NAMES: [RegExp, string][] = [
  [/\b(united states|u\.s\.a?\.?|usa|america)\b/i, 'US'],
  [/\b(united kingdom|great britain|england|scotland|wales|northern ireland|u\.k\.)\b/i, 'GB'],
  [/\bgermany|deutschland|allemagne\b/i, 'DE'], [/\bfrance|frankreich\b/i, 'FR'], [/\b(netherlands|holland|the netherlands|niederlande|pays-bas)\b/i, 'NL'],
  [/\bireland|irland|irlande\b/i, 'IE'], [/\bspain|españa|spanien|espagne\b/i, 'ES'], [/\bportugal\b/i, 'PT'], [/\bitaly|italia|italien|italie\b/i, 'IT'],
  [/\bsweden|sverige|schweden|suède\b/i, 'SE'], [/\bdenmark|dänemark|danemark\b/i, 'DK'], [/\bfinland|finnland\b/i, 'FI'], [/\bnorway|norwegen\b/i, 'NO'],
  [/\bpoland|polska|polen|pologne\b/i, 'PL'], [/\b(czech republic|czechia|tschechien)\b/i, 'CZ'], [/\baustria|österreich|osterreich|autriche\b/i, 'AT'],
  [/\bswitzerland|schweiz|suisse\b/i, 'CH'], [/\bbelgium|belgien|belgique\b/i, 'BE'], [/\bluxembourg\b/i, 'LU'],
  [/\bgreece\b/i, 'GR'], [/\bromania\b/i, 'RO'], [/\bbulgaria\b/i, 'BG'], [/\bhungary\b/i, 'HU'],
  [/\bcroatia\b/i, 'HR'], [/\bestonia\b/i, 'EE'], [/\blatvia\b/i, 'LV'], [/\blithuania\b/i, 'LT'],
  [/\bslovakia\b/i, 'SK'], [/\bslovenia\b/i, 'SI'], [/\bcyprus\b/i, 'CY'], [/\bmalta\b/i, 'MT'], [/\biceland\b/i, 'IS'],
  [/\bcanada\b/i, 'CA'], [/\bindia\b/i, 'IN'], [/\bsingapore\b/i, 'SG'], [/\baustralia\b/i, 'AU'], [/\bjapan\b/i, 'JP'],
  [/\bbrazil|brasil\b/i, 'BR'], [/\b(?<!new )(mexico|méxico)\b/i, 'MX'], [/\bisrael\b/i, 'IL'], [/\bchina\b/i, 'CN'],
  [/\bphilippines\b/i, 'PH'], [/\bargentina\b/i, 'AR'], [/\bcolombia\b/i, 'CO'], [/\bsouth africa\b/i, 'ZA'],
  [/\bunited arab emirates|uae|dubai\b/i, 'AE'], [/\bturkey|türkiye\b/i, 'TR'], [/\bukraine\b/i, 'UA'],
  [/\bserbia\b/i, 'RS'], [/\bkorea\b/i, 'KR'], [/\bnew zealand\b/i, 'NZ'], [/\bhong kong\b/i, 'HK'], [/\btaiwan\b/i, 'TW'],
]

const CITIES: [RegExp, string][] = [
  // US
  [/\b(new york|nyc|brooklyn|manhattan|san francisco|sf bay|bay area|los angeles|seattle|austin|boston|chicago|denver|boulder|atlanta|miami|dallas|houston|san jose|palo alto|mountain view|menlo park|sunnyvale|redwood city|san mateo|oakland|santa monica|san diego|portland|philadelphia|pittsburgh|washington,? d\.?c\.?|arlington|baltimore|minneapolis|detroit|nashville|raleigh|durham|charlotte|salt lake city|phoenix|las vegas|columbus|cincinnati|cleveland|st\.? louis|kansas city|indianapolis|madison|ann arbor|cambridge, ma|somerville|irvine|sacramento|tampa|orlando|jersey city|hoboken|stamford|princeton)\b/i, 'US'],
  // UK
  [/\b(london|manchester|edinburgh|glasgow|bristol|cambridge, uk|oxford|birmingham|leeds|belfast|cardiff|newcastle|sheffield|nottingham|liverpool|brighton|reading|milton keynes|bath)\b/i, 'GB'],
  // EU / EEA / CH
  [/\b(berlin|munich|münchen|hamburg|frankfurt|cologne|köln|stuttgart|düsseldorf|leipzig|dresden)\b/i, 'DE'],
  [/\b(paris|lyon|marseille|toulouse|nantes|bordeaux|lille|nice)\b/i, 'FR'],
  [/\b(amsterdam|rotterdam|utrecht|the hague|den haag|eindhoven|delft)\b/i, 'NL'],
  [/\b(dublin|cork|galway|limerick)\b/i, 'IE'],
  [/\b(madrid|barcelona|valencia|seville|sevilla|malaga|málaga|bilbao)\b/i, 'ES'],
  [/\b(lisbon|lisboa|porto)\b/i, 'PT'],
  [/\b(milan|milano|rome|roma|turin|torino|bologna)\b/i, 'IT'],
  [/\b(stockholm|gothenburg|göteborg|malmö|malmo)\b/i, 'SE'],
  [/\b(copenhagen|københavn|aarhus)\b/i, 'DK'],
  [/\b(helsinki|espoo|tampere)\b/i, 'FI'],
  [/\b(oslo|bergen|trondheim)\b/i, 'NO'],
  [/\b(warsaw|warszawa|krakow|kraków|wroclaw|wrocław|gdansk|gdańsk|poznan|poznań)\b/i, 'PL'],
  [/\b(prague|praha|brno)\b/i, 'CZ'],
  [/\b(vienna|wien|graz|linz)\b/i, 'AT'],
  [/\b(zurich|zürich|geneva|genève|basel|lausanne|bern|zug)\b/i, 'CH'],
  [/\b(brussels|bruxelles|antwerp|ghent)\b/i, 'BE'],
  [/\b(athens|thessaloniki)\b/i, 'GR'],
  [/\b(bucharest|cluj)\b/i, 'RO'],
  [/\b(sofia)\b/i, 'BG'],
  [/\b(budapest)\b/i, 'HU'],
  [/\b(tallinn|tartu)\b/i, 'EE'],
  [/\b(riga)\b/i, 'LV'],
  [/\b(vilnius|kaunas)\b/i, 'LT'],
  [/\b(zagreb)\b/i, 'HR'],
  [/\b(ljubljana)\b/i, 'SI'],
  [/\b(bratislava)\b/i, 'SK'],
  [/\b(reykjavik)\b/i, 'IS'],
  // Hubs outside the US, UK and Europe, for postings that name a city and nothing else.
  [/\b(toronto|vancouver|montreal|montréal|ottawa|calgary|edmonton|waterloo|winnipeg|halifax|mississauga)\b/i, 'CA'],
  [/\b(bangalore|bengaluru|hyderabad|pune|mumbai|new delhi|delhi|gurgaon|gurugram|noida|chennai|kolkata|ahmedabad)\b/i, 'IN'],
  [/\b(sydney|melbourne|brisbane|perth|canberra|adelaide)\b/i, 'AU'],
  [/\b(auckland|wellington|christchurch)\b/i, 'NZ'],
  [/\b(tel aviv|herzliya|jerusalem|haifa)\b/i, 'IL'],
  [/\b(são paulo|sao paulo|rio de janeiro|belo horizonte|curitiba)\b/i, 'BR'],
  [/\b(mexico city|ciudad de méxico|guadalajara|monterrey)\b/i, 'MX'],
  [/\b(buenos aires)\b/i, 'AR'],
  [/\b(bogot[aá]|medell[ií]n)\b/i, 'CO'],
  [/\b(santiago de chile)\b/i, 'CL'],
  [/\b(lima)\b(?=,? (peru|pe)\b)/i, 'PE'],
  [/\b(tokyo|osaka|yokohama|nagoya|fukuoka|kyoto)\b/i, 'JP'],
  [/東京|大阪|横浜|名古屋|福岡|京都/, 'JP'],
  [/\b(seoul|busan|incheon)\b/i, 'KR'],
  [/서울|부산|인천/, 'KR'],
  [/\b(shanghai|beijing|shenzhen|guangzhou|hangzhou)\b/i, 'CN'],
  // Mainland cities beyond the first tier: Chinese employers often list only the city, never "China".
  [/\b(chengdu|wuhan|nanjing|suzhou|tianjin|chongqing|xi['’]?an|xiamen|qingdao|dalian|hefei|zhengzhou|changsha|kunming|wuxi|dongguan|foshan|ningbo|shenyang|jinan|fuzhou|zhuhai|harbin|shijiazhuang|nanchang|guiyang|urumqi|lanzhou|haikou|sanya|zhongshan|huizhou|wenzhou|xuzhou|changzhou|nantong|yantai|taiyuan|nanning|guilin)\b/i, 'CN'],
  [/上海|北京|深圳|广州|廣州|杭州/, 'CN'],
  [/成都|武汉|武漢|南京|苏州|蘇州|天津|重庆|重慶|西安|厦门|廈門|青岛|青島|大连|大連|合肥|郑州|鄭州|长沙|長沙|昆明|无锡|無錫|东莞|東莞|佛山|宁波|寧波|沈阳|瀋陽|济南|濟南|福州|珠海/, 'CN'],
  [/\b(taipei|kaohsiung|taichung|hsinchu|tainan|taoyuan|new taipei)\b/i, 'TW'],
  [/台北|高雄|台中|新竹|台南|桃園|新北/, 'TW'],
  // Hong Kong districts, for postings that name the office and not the city. "Central" and "Aberdeen" are left out: both are
  // places elsewhere.
  [/\b(kowloon|wan chai|tsim sha tsui|kwun tong|quarry bay|causeway bay|admiralty|sha tin|tsuen wan|lai chi kok|kwai chung|hung hom|mong kok|kowloon bay|cheung sha wan|tseung kwan o|north point|sheung wan|tuen mun|yuen long|tai po|fo tan|lantau|chek lap kok|cyberport|kennedy town|sai ying pun)\b/i, 'HK'],
  [/香港|九龍|九龙|港島|中環|灣仔|尖沙咀|觀塘|沙田|荃灣|將軍澳|鰂魚涌|銅鑼灣|旺角|葵涌/, 'HK'],
  [/\b(macau|macao)\b|澳門|澳门/i, 'MO'],
  [/\b(dubai|abu dhabi)\b/i, 'AE'],
  [/\b(riyadh|jeddah)\b/i, 'SA'],
  [/\b(lagos|abuja)\b/i, 'NG'],
  [/\b(nairobi)\b/i, 'KE'],
  [/\b(cairo)\b/i, 'EG'],
  [/\b(cape town|johannesburg|pretoria|durban)\b/i, 'ZA'],
  [/\b(manila|makati|cebu)\b/i, 'PH'],
  [/\b(kuala lumpur)\b/i, 'MY'],
  [/\b(jakarta)\b/i, 'ID'],
  [/\b(bangkok)\b/i, 'TH'],
  [/\b(ho chi minh|hanoi)\b/i, 'VN'],
  [/\b(karachi|lahore|islamabad)\b/i, 'PK'],
  [/\b(dhaka)\b/i, 'BD'],
  [/\b(istanbul|ankara)\b/i, 'TR'],
  [/\b(kyiv|kiev|lviv)\b/i, 'UA'],
  [/\b(belgrade)\b/i, 'RS'],
]

/**
 * Every other country by its English name, so a posting from Nigeria or Vietnam is read as one. Names that are
 * also US states, common words or parts of longer names are skipped; they are caught by the lists above instead.
 */
const SKIPPED_NAMES = new Set(['Georgia', 'Chad', 'Jersey', 'Guinea', 'Niger', 'Jordan', 'Turkey', 'Mexico'])
const ALL_COUNTRY_NAMES: [RegExp, string][] = COUNTRIES.filter((c) => c.label.length > 3 && !c.label.includes(',') && !SKIPPED_NAMES.has(c.label)).map((c) => [
  new RegExp(`\\b${c.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'),
  c.id,
])

const US_STATES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC',
])
const US_STATE_NAMES =
  /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia(?!n)|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|west virginia|wisconsin|wyoming)\b/i

const REMOTE = /\b(remote|anywhere|distributed|work from home|wfh|telecommute|fully remote)\b/i
const HYBRID = /\bhybrid\b/i
const GLOBAL = /\b(anywhere|worldwide|global(ly)?|international|any location|all locations)\b/i
const EUROPE = /\b(europe|european union|emea|eu|eea|cet|cest)\b/i
const AMERICAS = /\b(north america|americas|us|usa|u\.s\.|united states|us[- ]based)\b/i
const UK = /\b(uk|united kingdom|gb)\b/i

const OCEANIA = ['AU', 'NZ', 'FJ', 'PG']
const SOUTHEAST_ASIA = ['SG', 'MY', 'ID', 'TH', 'VN', 'PH', 'KH', 'MM', 'LA', 'BN', 'TL']
const SOUTH_ASIA = ['IN', 'PK', 'BD', 'LK', 'NP', 'BT', 'MV']
const EAST_ASIA = ['JP', 'KR', 'CN', 'HK', 'TW', 'MO', 'MN']
const ASIA = [...EAST_ASIA, ...SOUTHEAST_ASIA, ...SOUTH_ASIA]
const GULF = ['AE', 'SA', 'QA', 'KW', 'BH', 'OM']
const MIDDLE_EAST = [...GULF, 'IL', 'JO', 'LB', 'IQ', 'TR']
const NORTH_AFRICA = ['EG', 'MA', 'TN', 'DZ', 'LY']
const AFRICA = [...NORTH_AFRICA, 'ZA', 'NG', 'KE', 'GH', 'ET', 'TZ', 'UG', 'RW', 'SN', 'CI', 'CM', 'ZM', 'BW', 'NA', 'MU', 'AO', 'MZ', 'ZW']
const LATAM = ['MX', 'BR', 'AR', 'CO', 'CL', 'PE', 'UY', 'CR', 'PA', 'DO', 'EC', 'GT', 'VE', 'BO', 'PY', 'SV', 'HN', 'NI', 'CU', 'JM', 'TT', 'PR']

/**
 * Named areas outside the US, UK and Europe that postings use for remote roles ("Remote - APAC"). Each one is the
 * countries the area means, so a candidate in any of them matches by country and no per-area logic is needed
 * downstream. Order matters: a specific area ("Southeast Asia") is removed from the text before a broader one ("Asia")
 * can claim it too.
 */
const AREAS: [RegExp, string[]][] = [
  [/\b(southeast asia|south[- ]east asia|asean)\b/i, SOUTHEAST_ASIA],
  [/\bsouth asia\b/i, SOUTH_ASIA],
  [/\beast asia\b/i, EAST_ASIA],
  [/\b(apac|apj|asia[- ]?pacific|asia[- ]?pac)\b/i, [...ASIA, ...OCEANIA]],
  [/\b(anz|au\/nz|aunz|australasia|oceania)\b/i, OCEANIA],
  [/\basia\b/i, ASIA],
  [/\b(latam|latin america|south america|central america|caribbean)\b/i, LATAM],
  [/\b(gcc|gulf states|gulf region)\b/i, GULF],
  [/\b(mena|middle east)\b/i, [...MIDDLE_EAST, ...NORTH_AFRICA]],
  [/\b(sub[- ]saharan africa)\b/i, AFRICA.filter((c) => !NORTH_AFRICA.includes(c))],
  [/(?<!south )\bafrica\b/i, AFRICA],
]
/** Time-zone codes people write instead of an area. Case-sensitive: "ist" and "sgt" are also ordinary words. */
const ZONES: [RegExp, string[]][] = [
  [/\b(SGT|HKT|PHT|WIB|JST|KST)\b/, [...ASIA, ...OCEANIA]],
  [/\b(AEST|AEDT|AWST|ACST|NZST|NZDT)\b/, OCEANIA],
]

/** Countries a named area or time zone stands for, or none when the text names no area. */
export function countriesFromAreas(text: string): string[] {
  const found = new Set<string>()
  let rest = text
  for (const [re, codes] of AREAS) {
    if (!re.test(rest)) continue
    for (const c of codes) found.add(c)
    rest = rest.replace(new RegExp(re.source, 'gi'), ' ')
  }
  for (const [re, codes] of ZONES) if (re.test(text)) for (const c of codes) found.add(c)
  return [...found]
}

export interface ParsedLocation {
  countries: string[]
  regions: MarketRegion[]
  workplace: Workplace
  remoteScope: RemoteScope | null
  /** null when the posting gives no usable location at all. */
  inRegion: boolean | null
}

export function countriesFromText(text: string): string[] {
  const found = new Set<string>()
  for (const [re, code] of COUNTRY_NAMES) if (re.test(text)) found.add(code)
  for (const [re, code] of CITIES) if (re.test(text)) found.add(code)
  for (const [re, code] of ALL_COUNTRY_NAMES) if (re.test(text)) found.add(code)
  if (US_STATE_NAMES.test(text)) found.add('US')
  // "Austin, TX" / "Remote - CA, US" style state codes, only after a comma or dash to avoid words like "IN".
  for (const m of text.matchAll(/[,\-–(]\s*([A-Z]{2})\b(?!\s*[a-z])/g)) {
    if (US_STATES.has(m[1]) && !(m[1] === 'CA' && /canada/i.test(text))) found.add('US')
  }
  // "Georgia" the country is rare in tech listings but appears; guard the US state match.
  if (/\btbilisi\b/i.test(text)) found.delete('US')
  return [...found]
}

function remoteScopeFrom(text: string, countries: string[], areaScoped = false): RemoteScope | null {
  if (!REMOTE.test(text)) return null
  if (GLOBAL.test(text)) return 'global'
  // "Remote - APAC" is open to those countries, not to everyone and not to a single region.
  if (areaScoped) return 'other'
  if (EUROPE.test(text)) return 'eu'
  if (UK.test(text)) return 'uk'
  if (AMERICAS.test(text)) return 'us'
  const regions = new Set(countries.map(regionForCountry))
  if (regions.size === 1) {
    const [only] = regions
    return only ?? 'other'
  }
  return countries.length ? 'other' : null
}

/**
 * Parses free-text locations ("London, UK · Hybrid", "Remote - US", "Berlin or Remote (EMEA)") into
 * countries, our market regions, workplace and remote scope. ATS-provided country codes are trusted first.
 */
export function parseLocation(raw: string | null, options: { countryCodes?: string[]; workplace?: Workplace } = {}): ParsedLocation {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim()
  const countries = new Set((options.countryCodes ?? []).map((c) => c.toUpperCase()))
  for (const c of countriesFromText(text)) countries.add(c)
  const named = [...countries]

  // Areas only mean something for remote roles; "APAC" next to an office is just a region the office covers.
  const remoteText = REMOTE.test(text) || options.workplace === 'remote'
  const areas = remoteText ? countriesFromAreas(text) : []
  for (const c of areas) countries.add(c)
  const list = [...countries]

  let workplace: Workplace = options.workplace && options.workplace !== 'unknown' ? options.workplace : 'unknown'
  if (workplace === 'unknown') {
    if (HYBRID.test(text)) workplace = 'hybrid'
    else if (REMOTE.test(text)) workplace = 'remote'
    else if (named.length) workplace = 'onsite'
  } else if (workplace === 'remote' && HYBRID.test(text) && !REMOTE.test(text)) {
    // The listing's own words beat a feed's flag: "Hybrid" with no mention of remote is an office job.
    workplace = 'hybrid'
  }

  const remoteScope = workplace === 'remote' || REMOTE.test(text) ? remoteScopeFrom(text, list, areas.length > 0) ?? (list.length ? null : 'global') : null
  const regions = new Set<MarketRegion>()
  for (const c of list) {
    const r = regionForCountry(c)
    if (r) regions.add(r)
  }
  if (remoteScope === 'us' || remoteScope === 'uk' || remoteScope === 'eu') regions.add(remoteScope)
  // "Remote - Europe or APAC": the area made the scope 'other', but the other half still belongs in Europe.
  if (areas.length && remoteScope === 'other') {
    if (EUROPE.test(text)) regions.add('eu')
    if (UK.test(text)) regions.add('uk')
    if (AMERICAS.test(text)) regions.add('us')
  }

  let inRegion: boolean | null = null
  if (regions.size || remoteScope === 'global') inRegion = true
  else if (list.length || remoteScope === 'other') inRegion = false

  return { countries: list, regions: [...regions], workplace, remoteScope, inRegion }
}
