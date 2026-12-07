import type { ExtractResult } from '../types'

export type Json = Record<string, unknown>

/** What an extractor returns when the board's server said `304 Not Modified`: nothing to read, nothing changed. */
export function notModifiedResult(etag: string | undefined): ExtractResult {
  return { jobs: [], snapshot: '', snapshotType: 'json', complete: true, pageUnchanged: true, etag }
}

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
  deutschland: 'DE',
  allemagne: 'DE',
  france: 'FR',
  frankreich: 'FR',
  spain: 'ES',
  españa: 'ES',
  spanien: 'ES',
  espagne: 'ES',
  portugal: 'PT',
  italy: 'IT',
  italia: 'IT',
  italien: 'IT',
  italie: 'IT',
  netherlands: 'NL',
  'the netherlands': 'NL',
  niederlande: 'NL',
  'pays-bas': 'NL',
  belgium: 'BE',
  belgien: 'BE',
  belgique: 'BE',
  luxembourg: 'LU',
  austria: 'AT',
  österreich: 'AT',
  osterreich: 'AT',
  autriche: 'AT',
  switzerland: 'CH',
  schweiz: 'CH',
  suisse: 'CH',
  denmark: 'DK',
  dänemark: 'DK',
  danemark: 'DK',
  sweden: 'SE',
  sverige: 'SE',
  schweden: 'SE',
  suède: 'SE',
  finland: 'FI',
  finnland: 'FI',
  norway: 'NO',
  norwegen: 'NO',
  poland: 'PL',
  polska: 'PL',
  polen: 'PL',
  pologne: 'PL',
  czechia: 'CZ',
  'czech republic': 'CZ',
  tschechien: 'CZ',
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
  irland: 'IE',
  irlande: 'IE',
  canada: 'CA',
  australia: 'AU',
  india: 'IN',
  singapore: 'SG',
  japan: 'JP',
  china: 'CN',
  'south korea': 'KR',
  korea: 'KR',
  taiwan: 'TW',
  'hong kong': 'HK',
  malaysia: 'MY',
  indonesia: 'ID',
  thailand: 'TH',
  vietnam: 'VN',
  philippines: 'PH',
  'united arab emirates': 'AE',
  uae: 'AE',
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
