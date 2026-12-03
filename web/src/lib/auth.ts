import 'server-only'
import type { User } from '@supabase/supabase-js'
import { notFound, redirect } from 'next/navigation'
import { after } from 'next/server'
import { cache } from 'react'
import { ensureStripeCustomer } from '@/lib/billing/stripe'
import { adminEmails } from '@/lib/env'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const getUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  // Backfill for sessions that never hit /auth/callback (in-app OTP). after() must not fail the page.
  if (user) {
    try {
      after(() => ensureStripeCustomer(user))
    } catch (err) {
      console.error('ensureStripeCustomer after() failed', err)
    }
  }
  return user
})

export async function requireUser(next = '/app'): Promise<User> {
  const user = await getUser()
  if (!user) redirect(`/login?next=${encodeURIComponent(next)}`)
  return user
}

/**
 * Admin gate for pages and server actions. Emails listed in ADMIN_EMAILS are promoted on first
 * visit, so nobody has to edit the database by hand to bootstrap an admin.
 */
export const requireAdmin = cache(async (): Promise<User> => {
  const user = await requireUser('/admin')
  const db = createServiceClient()
  const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profile?.role === 'admin') return user

  const email = user.email?.toLowerCase()
  if (email && adminEmails().includes(email)) {
    await db.from('profiles').upsert({ id: user.id, email, role: 'admin' }, { onConflict: 'id' })
    return user
  }
  notFound()
})
