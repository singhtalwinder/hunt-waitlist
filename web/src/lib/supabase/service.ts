import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/db/types'
import { requireEnv } from '@/lib/env'

export type ServiceClient = SupabaseClient<Database>

let serviceClient: ServiceClient | null = null

/** Server-only client that bypasses RLS. Never import from client components. */
export function createServiceClient(): ServiceClient {
  if (serviceClient) return serviceClient
  serviceClient = createClient<Database>(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
  return serviceClient
}
