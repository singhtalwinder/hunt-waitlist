'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  ADS_CONVERSIONS,
  adsConversion,
  gtagEvent,
  gtmEnabled,
  isRecentSignup,
  purchaseEvent,
  rememberOnce,
  setUserData,
  signUpMethod,
  type GtagPurchase,
} from '@/lib/analytics/gtag'

/**
 * Account creation for ads: only after a session exists (email OTP or Google OAuth), and only if
 * the account is new, so a returning login is not counted as a conversion.
 */
export function GoogleTagEvents() {
  useEffect(() => {
    if (!gtmEnabled()) return
    const supabase = createClient()
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== 'SIGNED_IN' && event !== 'INITIAL_SESSION') return
      const user = session?.user
      if (!user || !isRecentSignup(user.created_at)) return
      if (!rememberOnce(`hunt.gtag.sign_up.${user.id}`)) return
      setUserData(user.email)
      const method = signUpMethod(user.app_metadata?.provider)
      gtagEvent('sign_up', { method })
      adsConversion(ADS_CONVERSIONS.signUp, { transaction_id: user.id })
    })
    return () => subscription.unsubscribe()
  }, [])
  return null
}

/** Fires once after Stripe Checkout returns. `transaction_id` is the session id so Google can dedupe reloads. */
export function GoogleTagPurchase({ purchase }: { purchase: GtagPurchase }) {
  useEffect(() => {
    if (!gtmEnabled()) return
    if (!rememberOnce(`hunt.gtag.purchase.${purchase.transactionId}`)) return
    setUserData(purchase.email)
    gtagEvent('purchase', purchaseEvent(purchase))
    // A fully discounted checkout is not revenue, so it must not train bidding as a purchase.
    if (purchase.value > 0) adsConversion(ADS_CONVERSIONS.purchase, purchaseEvent(purchase))
  }, [purchase])
  return null
}
