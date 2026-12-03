import { NextResponse, type NextRequest } from 'next/server'
import type Stripe from 'stripe'
import { stripe, subscriptionIdFromCheckout, subscriptionIdFromInvoice, syncSubscription } from '@/lib/billing/stripe'
import { createServiceClient } from '@/lib/supabase/service'

export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const signature = req.headers.get('stripe-signature')
  if (!secret || !signature) return NextResponse.json({ error: 'Webhook not configured' }, { status: 400 })

  let event: Stripe.Event
  try {
    event = await stripe().webhooks.constructEventAsync(await req.text(), signature, secret)
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  const db = createServiceClient()
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const subscriptionId = subscriptionIdFromCheckout(event.data.object)
      if (subscriptionId) await syncSubscription(db, subscriptionId)
      break
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const subscriptionId = subscriptionIdFromInvoice(event.data.object)
      if (subscriptionId) await syncSubscription(db, subscriptionId)
      break
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
      await syncSubscription(db, event.data.object.id)
      break
  }
  // Errors above throw and return 500, so Stripe retries the event.
  return NextResponse.json({ received: true })
}
