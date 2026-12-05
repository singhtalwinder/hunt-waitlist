/** Google Tag Manager container. Ads conversions fire as `sign_up` and `purchase` on dataLayer. */
export const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID || 'GTM-M8XTJHTH'

/** Skip localhost so test clicks never count as Google Ads conversions. */
export function gtmEnabled(): boolean {
  return process.env.NODE_ENV === 'production'
}

export const SIGN_UP_WINDOW_MS = 24 * 60 * 60 * 1000

export interface GtagPurchase {
  transactionId: string
  value: number
  currency: string
  /** For enhanced conversions only; never sent as an event parameter. */
  email?: string | null
}

type DataLayer = unknown[]

function layer(): DataLayer | null {
  if (typeof window === 'undefined') return null
  const w = window as Window & { dataLayer?: DataLayer }
  w.dataLayer ??= []
  return w.dataLayer
}

/**
 * Google's gtag helper. The tag only recognises commands pushed as an `arguments` object, never a
 * plain array, so a rest-args push would silently never reach Google Ads.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function gtag(..._args: unknown[]): void {
  const dl = layer()
  if (!dl) return
  // eslint-disable-next-line prefer-rest-params
  dl.push(arguments)
}

/** `gtag('event', ...)` is what Google Ads conversion actions listen for (event name must match the action). */
export function gtagEvent(name: string, params?: Record<string, unknown>): void {
  gtag('event', name, params ?? {})
}

/** Google Ads conversion actions, as `send_to` values (`AW-<tag id>/<label>`). Purchase stays off until its label is set. */
export const ADS_CONVERSIONS = {
  signUp: process.env.NEXT_PUBLIC_ADS_SIGN_UP || 'AW-18613265102/ZJFaCOKAwMUdEM7Fv6tF',
  purchase: process.env.NEXT_PUBLIC_ADS_PURCHASE || '',
} as const

/**
 * Counts a conversion action. Same call as Google's "event snippet", run at the moment the thing
 * happens (account created, payment confirmed) rather than on page load. No-ops without a label.
 */
export function adsConversion(sendTo: string, params: Record<string, unknown> = {}): void {
  if (!sendTo) return
  gtag('event', 'conversion', { send_to: sendTo, ...params })
}

/**
 * Enhanced conversions: the Google tag hashes the email (SHA-256) before it leaves the browser.
 * Call before the conversion event so the hit carries it.
 */
export function setUserData(email: string | null | undefined): void {
  const clean = email?.trim().toLowerCase()
  if (!clean) return
  gtag('set', 'user_data', { email: clean })
}

/** Regions where Google needs consent first. Hunt has no cookie banner, so these stay denied. */
export const CONSENT_DENIED_REGIONS = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU',
  'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH',
] as const

/** Inline bootstrap: Consent Mode v2 defaults, then the standard GTM loader. Order matters. */
export function gtmBootstrap(id: string): string {
  return `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  region: ${JSON.stringify(CONSENT_DENIED_REGIONS)}
});
gtag('consent', 'default', {
  ad_storage: 'granted',
  ad_user_data: 'granted',
  ad_personalization: 'granted',
  analytics_storage: 'granted'
});
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;
j.src='https://www.googletagmanager.com/gtm.js?id='+i;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer',${JSON.stringify(id)});
`
}

export function isRecentSignup(createdAt: string, now = Date.now()): boolean {
  const age = now - Date.parse(createdAt)
  return Number.isFinite(age) && age < SIGN_UP_WINDOW_MS && age > -60_000
}

/** First time this browser records `key`. Private mode cannot persist, so we still fire once this visit. */
export function rememberOnce(key: string): boolean {
  try {
    if (localStorage.getItem(key)) return false
    localStorage.setItem(key, '1')
    return true
  } catch {
    return true
  }
}

export function signUpMethod(provider: string | undefined): 'google' | 'email' {
  return provider === 'google' ? 'google' : 'email'
}

export function purchaseEvent(purchase: GtagPurchase): Record<string, unknown> {
  return {
    transaction_id: purchase.transactionId,
    value: purchase.value,
    currency: purchase.currency,
  }
}
