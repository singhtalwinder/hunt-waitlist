import Stripe from 'stripe'
import { billingEnabled } from '@/lib/env'
import { createServiceClient, type ServiceClient } from '@/lib/supabase/service'

/** Free accounts see this many matches (in the app and in the weekly email) once billing is on. */
export const FREE_MATCH_LIMIT = 3

/** Labels Checkout Sessions in the Dashboard so we can compare this upgrade flow. */
export const CHECKOUT_INTEGRATION = 'hunt-pro-upgrade-xwntbqra'

const ACTIVE = new Set(['active', 'trialing', 'past_due'])

let client: Stripe | null = null
export function stripe(): Stripe {
  if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set')
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY)
  return client
}

export function subscriptionIdFromInvoice(invoice: Stripe.Invoice): string | null {
  const sub = invoice.parent?.subscription_details?.subscription
  if (!sub) return null
  return typeof sub === 'string' ? sub : sub.id
}

export function subscriptionIdFromCheckout(session: Stripe.Checkout.Session): string | null {
  if (session.mode !== 'subscription' || session.payment_status === 'unpaid' || !session.subscription) return null
  return typeof session.subscription === 'string' ? session.subscription : session.subscription.id
}

export interface CheckoutPurchase {
  transactionId: string
  value: number
  currency: string
}

/** Paid Checkout Session owned by this user, for the Google Ads purchase event. */
export function purchaseFromCheckoutSession(session: Stripe.Checkout.Session, userId: string): CheckoutPurchase | null {
  if (session.client_reference_id !== userId) return null
  if (session.payment_status === 'unpaid' || session.status === 'expired') return null
  return {
    transactionId: session.id,
    value: (session.amount_total ?? 0) / 100,
    currency: (session.currency ?? 'usd').toUpperCase(),
  }
}

export async function loadCheckoutPurchase(userId: string, sessionId: string): Promise<CheckoutPurchase | null> {
  if (!sessionId.startsWith('cs_') || !process.env.STRIPE_SECRET_KEY) return null
  try {
    return purchaseFromCheckoutSession(await stripe().checkout.sessions.retrieve(sessionId), userId)
  } catch {
    return null
  }
}

export function billingReady(): boolean {
  return billingEnabled() && !!process.env.STRIPE_SECRET_KEY && !!process.env.STRIPE_PRICE_ID
}

/** Everyone has full access until billing is switched on; then it needs an active subscription. */
export async function hasFullAccess(db: ServiceClient, userId: string): Promise<boolean> {
  if (!billingEnabled()) return true
  const { data } = await db.from('subscriptions').select('status').eq('user_id', userId).maybeSingle()
  return !!data?.status && ACTIVE.has(data.status)
}

export async function getOrCreateCustomer(db: ServiceClient, userId: string, email: string, name?: string | null): Promise<string> {
  const { data } = await db.from('subscriptions').select('stripe_customer_id').eq('user_id', userId).maybeSingle()
  if (data?.stripe_customer_id) return data.stripe_customer_id
  const customer = await stripe().customers.create(
    { email, name: name?.trim() || undefined, metadata: { user_id: userId } },
    { idempotencyKey: `customer:${userId}` },
  )
  const { error } = await db.from('subscriptions').upsert({ user_id: userId, stripe_customer_id: customer.id }, { onConflict: 'user_id' })
  if (error) throw error
  return customer.id
}

/** Creates a Stripe Customer as soon as Hunt has a confirmed user. Never throws — signup must not depend on Stripe. */
export async function ensureStripeCustomer(user: { id: string; email?: string | null; user_metadata?: Record<string, unknown> }): Promise<void> {
  if (!process.env.STRIPE_SECRET_KEY) {
    console.warn('ensureStripeCustomer skipped: STRIPE_SECRET_KEY is not set')
    return
  }
  if (!user.email) return
  const name = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : undefined
  try {
    await getOrCreateCustomer(createServiceClient(), user.id, user.email, name)
  } catch (err) {
    console.error('ensureStripeCustomer failed', err)
  }
}

/** Webhooks can arrive out of order, so every event re-reads the subscription and writes its current state. */
export async function syncSubscription(db: ServiceClient, subscriptionId: string): Promise<void> {
  const sub = await stripe().subscriptions.retrieve(subscriptionId)
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id
  let userId: string | undefined = sub.metadata?.user_id
  if (!userId) {
    const { data } = await db.from('subscriptions').select('user_id').eq('stripe_customer_id', customerId).maybeSingle()
    userId = data?.user_id ?? undefined
  }
  if (!userId) throw new Error(`No user for Stripe customer ${customerId}`)
  const item = sub.items.data[0]
  const { error } = await db.from('subscriptions').upsert(
    {
      user_id: userId,
      stripe_customer_id: customerId,
      stripe_subscription_id: sub.id,
      status: sub.status,
      price_id: item?.price.id ?? null,
      current_period_end: item?.current_period_end ? new Date(item.current_period_end * 1000).toISOString() : null,
    },
    { onConflict: 'user_id' },
  )
  if (error) throw error
}
