import { type EmailOtpType } from '@supabase/supabase-js'
import { type NextRequest, NextResponse } from 'next/server'
import { after } from 'next/server'
import { ensureStripeCustomer } from '@/lib/billing/stripe'
import { createClient } from '@/lib/supabase/server'

function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/app'
}

async function provisionStripeCustomer(supabase: Awaited<ReturnType<typeof createClient>>) {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (user) after(() => ensureStripeCustomer(user))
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
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      await provisionStripeCustomer(supabase)
      return NextResponse.redirect(redirectTo)
    }
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
    if (!error) {
      await provisionStripeCustomer(supabase)
      return NextResponse.redirect(redirectTo)
    }
  }

  redirectTo.pathname = '/auth/auth-error'
  return NextResponse.redirect(redirectTo)
}
