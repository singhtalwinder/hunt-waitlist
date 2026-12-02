import type { Json } from '@/lib/db/database.types'
import type { ServiceClient } from '@/lib/supabase/service'

export type TrackedEvent = {
  id: string
  name: string
  user_id: string | null
  properties: Record<string, unknown>
  created_at: string
  profiles: { email: string; full_name: string | null } | null
}

function asProps(value: Json | null): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** Client-side events in a window, excluding operator accounts. Newest first. */
export async function loadTrackedEvents(db: ServiceClient, since: string, limit = 5000): Promise<TrackedEvent[]> {
  const { data, error } = await db
    .from('product_events')
    .select('id, name, user_id, properties, created_at, profiles!inner(email, full_name, exclude_from_tracking)')
    .eq('profiles.exclude_from_tracking', false)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    user_id: row.user_id,
    properties: asProps(row.properties),
    created_at: row.created_at,
    profiles: row.profiles as { email: string; full_name: string | null } | null,
  }))
}
