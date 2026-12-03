import { type EmailOtpType, type User } from '@supabase/supabase-js'
import { type NextRequest, NextResponse } from 'next/server'
import { ensureStripeCustomer } from '@/lib/billing/stripe'
import { createClient } from '@/lib/supabase/server'

function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/app'
}

/** Google and magic-link land here. Await Stripe so the OAuth redirect cannot drop customer creation. */
async function provisionStripeCustomer(user: User | null) {
  if (user) await ensureStripeCustomer(user)
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const code = searchParams.get('code')
  const tokenHash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const next = safeNext(searchParams.get('next'))

  const redirectTo = request.nextUrl.clone()
  redirectTo.pathname = next
  redirectTo.search = ''

  const supabase = await createClient()

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      await provisionStripeCustomer(data.user)
      return NextResponse.redirect(redirectTo)
    }
  } else if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) {
      await provisionStripeCustomer(data.user)
      return NextResponse.redirect(redirectTo)
    }
  }

  redirectTo.pathname = '/auth/auth-error'
  return NextResponse.redirect(redirectTo)
}
