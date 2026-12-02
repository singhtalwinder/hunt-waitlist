'use server'

import { getUser } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { requestContext } from './context'
import { isProductEvent } from './events'
import { track } from './track'

/** Client-side funnel events (sessions, apply clicks, onboarding steps). */
export async function recordProductEvent(name: string, properties?: Record<string, unknown>): Promise<void> {
  if (!isProductEvent(name)) return
  const user = await getUser()
  if (!user) return
  const meta = await requestContext()
  await track(createServiceClient(), { name, userId: user.id, properties: { ...meta, ...properties } })
}
