/**
 * Currencies: which one a country uses, what a posted salary is worth in another, and how to show it.
 *
 * Rates are "units of currency per 1 USD". `getRates()` pulls current ones (cached for half a day) and falls back
 * to the approximate table below when the provider is down, so conversion never blocks matching or a page.
 * Pure functions take the rates as an argument so tests and static pages stay deterministic.
 */

export type Rates = Record<string, number>

/** Approximate fallback rates. Only used when live rates can't be fetched. */
export const FALLBACK_RATES: Rates = {
  USD: 1, EUR: 0.92, GBP: 0.79, CHF: 0.88, SEK: 10.5, NOK: 10.7, DKK: 6.9, ISK: 138, PLN: 4.0, CZK: 23, HUF: 360, RON: 4.6, UAH: 41, TRY: 40,
  RUB: 90, RSD: 108, BAM: 1.8, MKD: 56, ALL: 93, MDL: 17.5, GEL: 2.7, AMD: 390, AZN: 1.7, BYN: 3.3, KZT: 500, UZS: 12500,
  CAD: 1.37, AUD: 1.5, NZD: 1.64, JPY: 150, CNY: 7.2, HKD: 7.8, SGD: 1.34, KRW: 1350, TWD: 32, INR: 84, IDR: 15800, MYR: 4.5, THB: 35,
  VND: 25000, PHP: 57, PKR: 280, BDT: 120, LKR: 300, NPR: 134, KHR: 4100, LAK: 21000, MMK: 2100, MNT: 3400, BND: 1.34,
  AED: 3.6725, SAR: 3.75, QAR: 3.64, KWD: 0.307, BHD: 0.376, OMR: 0.385, ILS: 3.7, JOD: 0.709, IQD: 1310,
  EGP: 49, MAD: 10, TND: 3.1, DZD: 135, NGN: 1550, GHS: 15, KES: 129, ZAR: 18.5, ETB: 120, TZS: 2650, UGX: 3700, ZMW: 27, BWP: 13.6,
  MUR: 46, RWF: 1350, AOA: 920, MZN: 64, XOF: 603, XAF: 603,
  MXN: 18, BRL: 5.5, ARS: 1000, CLP: 950, COP: 4100, PEN: 3.75, UYU: 41, BOB: 6.9, PYG: 7800, CRC: 510, GTQ: 7.7, HNL: 25,
  DOP: 60, JMD: 157, TTD: 6.8,
}

/** The countries that use each currency (ISO 3166-1 alpha-2). A country not listed anywhere falls back to USD. */
const CURRENCY_COUNTRIES: Record<string, string> = {
  USD: 'US EC SV PR GU AS VI MP TL PW FM MH TC VG PA',
  EUR: 'AT BE BG HR CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES AD MC SM VA ME XK',
  GBP: 'GB GG JE IM', CHF: 'CH LI', SEK: 'SE', NOK: 'NO', DKK: 'DK GL FO', ISK: 'IS', PLN: 'PL', CZK: 'CZ', HUF: 'HU', RON: 'RO',
  UAH: 'UA', TRY: 'TR', RUB: 'RU', RSD: 'RS', BAM: 'BA', MKD: 'MK', ALL: 'AL', MDL: 'MD', GEL: 'GE', AMD: 'AM', AZN: 'AZ', BYN: 'BY',
  KZT: 'KZ', UZS: 'UZ',
  CAD: 'CA', AUD: 'AU KI NR TV', NZD: 'NZ CK NU', JPY: 'JP', CNY: 'CN', HKD: 'HK', SGD: 'SG', KRW: 'KR', TWD: 'TW', INR: 'IN BT', IDR: 'ID',
  MYR: 'MY', THB: 'TH', VND: 'VN', PHP: 'PH', PKR: 'PK', BDT: 'BD', LKR: 'LK', NPR: 'NP', KHR: 'KH', LAK: 'LA', MMK: 'MM', MNT: 'MN', BND: 'BN',
  AED: 'AE', SAR: 'SA', QAR: 'QA', KWD: 'KW', BHD: 'BH', OMR: 'OM', ILS: 'IL PS', JOD: 'JO', IQD: 'IQ',
  EGP: 'EG', MAD: 'MA', TND: 'TN', DZD: 'DZ', NGN: 'NG', GHS: 'GH', KES: 'KE', ZAR: 'ZA LS SZ NA', ETB: 'ET', TZS: 'TZ', UGX: 'UG', ZMW: 'ZM',
  BWP: 'BW', MUR: 'MU', RWF: 'RW', AOA: 'AO', MZN: 'MZ', XOF: 'SN CI ML BF BJ NE TG GW', XAF: 'CM GA CG TD GQ CF',
  MXN: 'MX', BRL: 'BR', ARS: 'AR', CLP: 'CL', COP: 'CO', PEN: 'PE', UYU: 'UY', BOB: 'BO', PYG: 'PY', CRC: 'CR', GTQ: 'GT', HNL: 'HN',
  DOP: 'DO', JMD: 'JM', TTD: 'TT',
}

const COUNTRY_CURRENCY = new Map<string, string>(
  Object.entries(CURRENCY_COUNTRIES).flatMap(([currency, countries]) => countries.split(' ').map((c): [string, string] => [c, currency])),
)

/** The currency people in a country think in. Unknown countries get USD. */
export function currencyForCountry(country: string | null | undefined): string {
  return (country && COUNTRY_CURRENCY.get(country.toUpperCase())) || 'USD'
}

const NAMES = new Intl.DisplayNames(['en'], { type: 'currency' })

function currencyName(code: string): string {
  try {
    return NAMES.of(code) ?? code
  } catch {
    return code
  }
}

/** Every currency we can convert, USD/GBP/EUR first, for pickers. */
export const CURRENCIES: readonly { id: string; label: string }[] = [
  ...['USD', 'GBP', 'EUR'],
  ...Object.keys(FALLBACK_RATES)
    .filter((c) => !['USD', 'GBP', 'EUR'].includes(c))
    .sort((a, b) => currencyName(a).localeCompare(currencyName(b))),
].map((id) => ({ id, label: `${id} · ${currencyName(id)}` }))

export const isCurrency = (code: string | null | undefined): code is string => !!code && code.toUpperCase() in FALLBACK_RATES

/**
 * Converts between currencies through USD. Returns null when either currency has no rate, so callers can leave a
 * salary alone rather than compare numbers in different units.
 */
export function convertAmount(amount: number, from: string, to: string, rates: Rates = FALLBACK_RATES): number | null {
  const f = from.toUpperCase()
  const t = to.toUpperCase()
  if (f === t) return amount
  const rf = rates[f] ?? FALLBACK_RATES[f]
  const rt = rates[t] ?? FALLBACK_RATES[t]
  if (!rf || !rt) return null
  return (amount / rf) * rt
}

const HALF_DAY = 12 * 3600_000
let cached: { at: number; rates: Rates } | null = null

/** Current rates (units per USD), cached in memory. Never throws; falls back to the approximate table. */
export async function getRates(): Promise<Rates> {
  if (cached && Date.now() - cached.at < HALF_DAY) return cached.rates
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(4000), next: { revalidate: 43_200 } })
    if (res.ok) {
      const data = (await res.json()) as { result?: string; rates?: Rates }
      if (data.result === 'success' && data.rates && data.rates.USD === 1) {
        cached = { at: Date.now(), rates: { ...FALLBACK_RATES, ...data.rates } }
        return cached.rates
      }
    }
  } catch {
    // fall through to the table
  }
  // Retry soon rather than in half a day, but don't hammer the provider on every call.
  cached = { at: Date.now() - HALF_DAY + 10 * 60_000, rates: cached?.rates ?? FALLBACK_RATES }
  return cached.rates
}

const SYMBOLS: Record<string, string> = {
  USD: '$', GBP: '£', EUR: '€', JPY: '¥', CNY: 'CN¥', INR: '₹', KRW: '₩', ILS: '₪', CAD: 'C$', AUD: 'A$', NZD: 'NZ$', SGD: 'S$', HKD: 'HK$',
  BRL: 'R$', MXN: 'MX$', ZAR: 'R', PHP: '₱', NGN: '₦', VND: '₫', TRY: '₺', UAH: '₴', PLN: 'zł', CHF: 'CHF ', SEK: 'kr ', NOK: 'kr ', DKK: 'kr ',
}

function money(n: number, currency: string): string {
  const sym = SYMBOLS[currency] ?? `${currency} `
  // Large-unit currencies (yen, rupees, won, dong) read better in thousands too; 1,250,000 becomes 1.25m.
  if (n >= 1_000_000) return `${sym}${(Math.round(n / 10_000) / 100).toString()}m`
  return `${sym}${Math.round(n / 1000)}k`
}

export function formatRange(min: number | null, max: number | null, currency: string): string | null {
  if (!min && !max) return null
  const cur = currency.toUpperCase()
  return min && max && min !== max ? `${money(min, cur)}–${money(max, cur)}` : money((max ?? min)!, cur)
}

/**
 * A salary as the reader would like to see it: in their currency when we can convert, with what the job
 * actually lists alongside ("≈ £63k–£79k (listed $80k–$100k)"). Without a target currency, or when no rate is
 * known, it's shown as listed.
 */
export function formatSalary(min: number | null, max: number | null, currency: string | null, target: string | null, rates: Rates = FALLBACK_RATES): string | null {
  if (!min && !max) return null
  const listed = formatRange(min, max, currency ?? 'USD')
  if (!currency) return (min && max && min !== max ? `${Math.round(min / 1000)}k–${Math.round(max / 1000)}k` : `${Math.round((max ?? min)! / 1000)}k`) || null
  if (!target || target.toUpperCase() === currency.toUpperCase()) return listed
  const cmin = min ? convertAmount(min, currency, target, rates) : null
  const cmax = max ? convertAmount(max, currency, target, rates) : null
  if ((min && cmin === null) || (max && cmax === null)) return listed
  // Round to a tidy figure so the approximation doesn't look falsely precise.
  const tidy = (n: number | null) => (n === null ? null : n >= 100_000 ? Math.round(n / 5000) * 5000 : Math.round(n / 1000) * 1000)
  return `≈ ${formatRange(tidy(cmin), tidy(cmax), target)} (listed ${listed})`
}
