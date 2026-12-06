import type { Json } from '@/lib/db/database.types'
import type { ServiceClient } from '@/lib/supabase/service'

/** The long walks that resume across scheduled runs. Each keeps one row in `discovery_cursors`. */
export type CursorName = 'common_crawl_archive' | 'wayback' | 'workable_search' | 'web_search' | 'sec'

export async function loadCursor<T extends object>(db: ServiceClient, name: CursorName): Promise<Partial<T>> {
  const { data, error } = await db.from('discovery_cursors').select('cursor').eq('name', name).maybeSingle()
  if (error) throw error
  const cursor = data?.cursor
  return cursor && typeof cursor === 'object' && !Array.isArray(cursor) ? (cursor as Partial<T>) : {}
}

export async function saveCursor<T extends object>(db: ServiceClient, name: CursorName, cursor: T): Promise<void> {
  const { error } = await db.from('discovery_cursors').upsert({ name, cursor: cursor as unknown as Json, updated_at: new Date().toISOString() }, { onConflict: 'name' })
  if (error) throw error
}
