import type { Json } from '@/lib/db/database.types'
import type { ServiceClient } from '@/lib/supabase/service'
import { isProductEvent, type ProductEventName } from './events'

function asJson(value: Record<string, unknown> | undefined): Json {
  return JSON.parse(JSON.stringify(value ?? {})) as Json
}

/** Append a product event. Failures are logged, never thrown: tracking must not break the product. */
export async function track(
  db: ServiceClient,
  event: { name: ProductEventName; userId?: string | null; properties?: Record<string, unknown> },
): Promise<void> {
  if (!isProductEvent(event.name)) return
  if (event.userId) {
    const { data } = await db.from('profiles').select('exclude_from_tracking').eq('id', event.userId).maybeSingle()
    if (data?.exclude_from_tracking) return
  }
  const { error } = await db.from('product_events').insert({
    name: event.name,
    user_id: event.userId ?? null,
    properties: asJson(event.properties),
  })
  if (error) console.error('track failed', event.name, error.message)
}
