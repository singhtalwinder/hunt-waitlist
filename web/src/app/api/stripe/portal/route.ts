import { NextResponse, type NextRequest } from 'next/server'
import { stripe } from '@/lib/billing/stripe'
import { siteUrl } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export async function POST(req: NextRequest) {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser()
  if (!user) return NextResponse.redirect(new URL('/login?next=/app/settings', req.url), 303)
  const { data } = await createServiceClient().from('subscriptions').select('stripe_customer_id').eq('user_id', user.id).maybeSingle()
  if (!data?.stripe_customer_id) return NextResponse.redirect(new URL('/app/settings', req.url), 303)
  const session = await stripe().billingPortal.sessions.create({ customer: data.stripe_customer_id, return_url: `${siteUrl()}/app/settings` })
  return NextResponse.redirect(session.url, 303)
}
