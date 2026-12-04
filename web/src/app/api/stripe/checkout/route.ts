import { NextResponse, type NextRequest } from 'next/server'
import { billingReady, CHECKOUT_INTEGRATION, getOrCreateCustomer, stripe } from '@/lib/billing/stripe'
import { siteUrl } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export async function POST(req: NextRequest) {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user?.email) return NextResponse.redirect(new URL('/login?next=/app/settings', req.url), 303)
  if (!billingReady()) return NextResponse.redirect(new URL('/app/settings?billing=unavailable', req.url), 303)

  const customer = await getOrCreateCustomer(createServiceClient(), user.id, user.email)
  const session = await stripe().checkout.sessions.create({
    mode: 'subscription',
    ui_mode: 'hosted_page',
    customer,
    line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
    subscription_data: {
      metadata: { user_id: user.id },
      billing_mode: { type: 'flexible' },
    },
    client_reference_id: user.id,
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    customer_update: { address: 'auto', name: 'auto' },
    integration_identifier: CHECKOUT_INTEGRATION,
    success_url: `${siteUrl()}/app/settings?billing=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${siteUrl()}/app/settings?billing=cancelled`,
  })
  return NextResponse.redirect(session.url!, 303)
}
