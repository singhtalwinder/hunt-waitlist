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
}

type DataLayer = unknown[]

function layer(): DataLayer | null {
  if (typeof window === 'undefined') return null
  const w = window as Window & { dataLayer?: DataLayer }
  w.dataLayer ??= []
  return w.dataLayer
}

/** Same helper Google's snippet installs: `gtag('event', name, params)` lands on dataLayer. */
export function gtag(...args: unknown[]): void {
  layer()?.push(args)
}

/**
 * Custom event for GTM triggers (`event: 'sign_up'`) plus the gtag form, so either a GTM tag or a
 * later gtag conversion ID can pick it up.
 */
export function gtagEvent(name: string, params?: Record<string, unknown>): void {
  const dl = layer()
  if (!dl) return
  dl.push({ event: name, ...params })
  gtag('event', name, params)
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
