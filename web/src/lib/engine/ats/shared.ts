export type Json = Record<string, unknown>

export function asRecord(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function str(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  return s ? s : null
}

export function joinNonEmpty(values: unknown[], sep = '; '): string | null {
  const parts = [...new Set(values.map(str).filter((v): v is string => !!v))]
  return parts.length ? parts.join(sep) : null
}

export function workplaceFrom(value: unknown): 'remote' | 'hybrid' | 'onsite' | 'unknown' {
  const v = String(value ?? '').toLowerCase().replace(/[^a-z]/g, '')
  if (v.includes('remote') || v === 'telecommute') return 'remote'
  if (v.includes('hybrid')) return 'hybrid'
  if (v.includes('onsite') || v.includes('office') || v === 'inperson') return 'onsite'
  return 'unknown'
}

const COUNTRY_NAME_TO_ISO: Record<string, string> = {
  'united states': 'US',
  'united states of america': 'US',
  usa: 'US',
  us: 'US',
  'united kingdom': 'GB',
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  ireland: 'IE',
  germany: 'DE',
  france: 'FR',
  spain: 'ES',
  portugal: 'PT',
  italy: 'IT',
  netherlands: 'NL',
  'the netherlands': 'NL',
  belgium: 'BE',
  luxembourg: 'LU',
  austria: 'AT',
  switzerland: 'CH',
  denmark: 'DK',
  sweden: 'SE',
  finland: 'FI',
  norway: 'NO',
  poland: 'PL',
  czechia: 'CZ',
  'czech republic': 'CZ',
  slovakia: 'SK',
  hungary: 'HU',
  romania: 'RO',
  bulgaria: 'BG',
  greece: 'GR',
  croatia: 'HR',
  slovenia: 'SI',
  estonia: 'EE',
  latvia: 'LV',
  lithuania: 'LT',
  cyprus: 'CY',
  malta: 'MT',
  canada: 'CA',
  australia: 'AU',
  india: 'IN',
  singapore: 'SG',
  japan: 'JP',
  brazil: 'BR',
  mexico: 'MX',
  israel: 'IL',
}

/** Converts a country name or ISO-2 code into ISO-2, or null. */
export function countryCode(value: unknown): string | null {
  const v = str(value)
  if (!v) return null
  if (/^[a-z]{2}$/i.test(v)) {
    const code = v.toUpperCase()
    return code === 'UK' ? 'GB' : code
  }
  return COUNTRY_NAME_TO_ISO[v.toLowerCase()] ?? null
}

export function uniqueCodes(values: unknown[]): string[] {
  return [...new Set(values.map(countryCode).filter((v): v is string => !!v))]
}
