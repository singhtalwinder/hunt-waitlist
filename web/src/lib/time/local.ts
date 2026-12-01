/**
 * Local time for a candidate, derived from the one location signal we store: the country they said they live in
 * (`preferences.homeCountry`, an ISO code), falling back to the first region they picked. We never ask for a timezone.
 *
 * Countries that span several zones get one representative zone (the most populous), so a user on the far side of
 * the US could get their email an hour or three off the target. That is the cost of not asking.
 */

/** Local hours (24h clock) at which the new-matches alert may go out. */
export const ALERT_HOURS: readonly number[] = [9, 18]

const BY_COUNTRY: Record<string, string> = {
  US: 'America/New_York', CA: 'America/Toronto', MX: 'America/Mexico_City', BR: 'America/Sao_Paulo', AR: 'America/Argentina/Buenos_Aires',
  CL: 'America/Santiago', CO: 'America/Bogota', PE: 'America/Lima', VE: 'America/Caracas', EC: 'America/Guayaquil', UY: 'America/Montevideo',
  CR: 'America/Costa_Rica', PA: 'America/Panama', DO: 'America/Santo_Domingo', JM: 'America/Jamaica', PR: 'America/Puerto_Rico',
  GB: 'Europe/London', IE: 'Europe/Dublin', PT: 'Europe/Lisbon', ES: 'Europe/Madrid', FR: 'Europe/Paris', BE: 'Europe/Brussels',
  NL: 'Europe/Amsterdam', LU: 'Europe/Luxembourg', DE: 'Europe/Berlin', CH: 'Europe/Zurich', AT: 'Europe/Vienna', IT: 'Europe/Rome',
  DK: 'Europe/Copenhagen', NO: 'Europe/Oslo', SE: 'Europe/Stockholm', PL: 'Europe/Warsaw', CZ: 'Europe/Prague', SK: 'Europe/Bratislava',
  HU: 'Europe/Budapest', SI: 'Europe/Ljubljana', HR: 'Europe/Zagreb', RS: 'Europe/Belgrade', BA: 'Europe/Sarajevo', MT: 'Europe/Malta',
  FI: 'Europe/Helsinki', EE: 'Europe/Tallinn', LV: 'Europe/Riga', LT: 'Europe/Vilnius', RO: 'Europe/Bucharest', BG: 'Europe/Sofia',
  GR: 'Europe/Athens', CY: 'Asia/Nicosia', UA: 'Europe/Kyiv', TR: 'Europe/Istanbul', RU: 'Europe/Moscow', IS: 'Atlantic/Reykjavik',
  IL: 'Asia/Jerusalem', AE: 'Asia/Dubai', SA: 'Asia/Riyadh', QA: 'Asia/Qatar', KW: 'Asia/Kuwait', BH: 'Asia/Bahrain', OM: 'Asia/Muscat',
  JO: 'Asia/Amman', LB: 'Asia/Beirut', EG: 'Africa/Cairo', MA: 'Africa/Casablanca', DZ: 'Africa/Algiers', TN: 'Africa/Tunis',
  NG: 'Africa/Lagos', GH: 'Africa/Accra', KE: 'Africa/Nairobi', ET: 'Africa/Addis_Ababa', TZ: 'Africa/Dar_es_Salaam', UG: 'Africa/Kampala',
  ZA: 'Africa/Johannesburg', IN: 'Asia/Kolkata', PK: 'Asia/Karachi', BD: 'Asia/Dhaka', LK: 'Asia/Colombo', NP: 'Asia/Kathmandu',
  SG: 'Asia/Singapore', MY: 'Asia/Kuala_Lumpur', ID: 'Asia/Jakarta', TH: 'Asia/Bangkok', VN: 'Asia/Ho_Chi_Minh', PH: 'Asia/Manila',
  HK: 'Asia/Hong_Kong', CN: 'Asia/Shanghai', TW: 'Asia/Taipei', JP: 'Asia/Tokyo', KR: 'Asia/Seoul', KZ: 'Asia/Almaty',
  AU: 'Australia/Sydney', NZ: 'Pacific/Auckland',
}

/** Fallback when only a region (not a country) is known. Mirrors the region ids used in candidate preferences. */
const BY_REGION: Record<string, string> = {
  us: 'America/New_York', usa: 'America/New_York', uk: 'Europe/London', eu: 'Europe/Berlin', europe: 'Europe/Berlin',
  canada: 'America/Toronto', ca: 'America/Toronto', au: 'Australia/Sydney', anz: 'Australia/Sydney',
}

export interface LocationPrefs {
  homeCountry?: unknown
  regions?: unknown
}

/** The IANA zone to use for this candidate, or null when we can't tell (then we send nothing rather than guess). */
export function timezoneFor(prefs: LocationPrefs | null | undefined): string | null {
  const country = typeof prefs?.homeCountry === 'string' ? prefs.homeCountry.trim().toUpperCase() : ''
  if (BY_COUNTRY[country]) return BY_COUNTRY[country]
  const regions = Array.isArray(prefs?.regions) ? prefs.regions : []
  for (const r of regions) {
    const zone = typeof r === 'string' ? BY_REGION[r.trim().toLowerCase()] : undefined
    if (zone) return zone
  }
  return null
}

/** The local calendar date (YYYY-MM-DD) and hour (0-23) in a zone at an instant. */
export function localParts(now: Date, timeZone: string): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) }
}

/**
 * A key such as `2026-12-01T09` when it is currently one of the alert hours in the zone, else null. The key is unique
 * per local slot, so it doubles as the idempotency key: a repeated scheduler run in the same hour sends nothing twice.
 */
export function alertSlot(now: Date, timeZone: string, hours: readonly number[] = ALERT_HOURS): string | null {
  const { date, hour } = localParts(now, timeZone)
  return hours.includes(hour) ? `${date}T${String(hour).padStart(2, '0')}` : null
}
