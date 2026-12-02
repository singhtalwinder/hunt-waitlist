'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'
import { createClient } from '@/lib/supabase/client'

/** Links PostHog to the signed-in Supabase user. Reset only on sign-out so anonymous visitors keep a stable ID. */
export function PostHogIdentify() {
  useEffect(() => {
    const supabase = createClient()
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const user = session?.user
      if (user) {
        posthog.identify(user.id, {
          email: user.email,
          name: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : undefined,
        })
        return
      }
      if (event === 'SIGNED_OUT') posthog.reset()
    })
    return () => subscription.unsubscribe()
  }, [])
  return null
}
