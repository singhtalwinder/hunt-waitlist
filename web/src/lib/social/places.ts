/**
 * Turns the free-text locations on a job ("Austin, TX, United States", "San Francisco; New York") into things a
 * post can name: a short place label and, for the US, a state. There is no state column, and parsing is deliberately
 * conservative: when it is not sure it returns null and the role simply is not counted toward any state.
 */

export const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
  DC: 'Washington, DC', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota',
  MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon',
  PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}

const STATE_BY_NAME = new Map(Object.entries(US_STATES).map(([code, name]) => [name.toLowerCase(), code]))
STATE_BY_NAME.set('district of columbia', 'DC')
STATE_BY_NAME.set('washington dc', 'DC')
STATE_BY_NAME.set('washington d.c.', 'DC')

const COUNTRY_WORDS = /^(united states( of america)?|usa|u\.s\.a?\.?|us|united kingdom|uk|canada|remote)$/i

/** First location of a possibly multi-location string. */
function firstLocation(raw: string): string {
  return raw.split(/[;|]/)[0].trim()
}

/**
 * The US state code for a location, or null. Reads "City, ST", "City, State", "City ST" and a bare state, but only
 * from the first location, and only when the job is in the US (or states no country at all).
 */
export function usStateFromLocation(raw: string | null | undefined, countries: readonly string[] = []): string | null {
  if (!raw) return null
  if (countries.length && !countries.includes('US')) return null
  const parts = firstLocation(raw).split(',').map((p) => p.trim()).filter(Boolean)
  // City, ST  /  City, State  (the state is never the first part unless it is the whole location)
  for (const part of parts.length === 1 ? parts : parts.slice(1)) {
    const asCode = part.toUpperCase()
    if (part.length === 2 && US_STATES[asCode] && part === part.toUpperCase()) return asCode
    const byName = STATE_BY_NAME.get(part.toLowerCase())
    if (byName) return byName
  }
  // "Austin TX": a trailing two-letter code with no comma.
  const trailing = /^(.+?)\s+([A-Z]{2})$/.exec(parts[0] ?? '')
  if (trailing && US_STATES[trailing[2]] && parts.length === 1) return trailing[2]
  return null
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

export function countryName(code: string): string {
  try {
    return regionNames.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

/**
 * A short place for a role line: "Remote", "Austin, TX", "London", or the country name when there is nothing better.
 * Drops a trailing country from the text, since the segment or the reader already knows it.
 */
export function placeLabel(raw: string | null | undefined, countries: readonly string[], workplace: string | null, max = 28): string {
  if (workplace === 'remote') return 'Remote'
  const parts = firstLocation(raw ?? '').split(',').map((p) => p.trim()).filter(Boolean)
  while (parts.length > 1 && COUNTRY_WORDS.test(parts[parts.length - 1])) parts.pop()
  const place = [parts[0], parts[1]].filter((x): x is string => !!x)
  if (place.length === 2) {
    const [city, region] = place
    const country = countries[0] ? countryName(countries[0]).toLowerCase() : ''
    const state = !countries.length || countries.includes('US') ? STATE_BY_NAME.get(region.toLowerCase()) : undefined
    // "Vienna, Vienna" and "Barcelona, Spain" repeat themselves; "Denver, Colorado" is tidier as "Denver, CO".
    if (region.toLowerCase() === city.toLowerCase() || region.toLowerCase() === country) place.pop()
    else if (state) place[1] = state
  }
  const text = place.join(', ')
  const label = text && !COUNTRY_WORDS.test(text) ? text : countries[0] ? countryName(countries[0]) : ''
  return label.length <= max ? label : `${label.slice(0, max - 1).trimEnd()}…`
}
