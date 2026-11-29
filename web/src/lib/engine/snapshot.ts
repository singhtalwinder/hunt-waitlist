import { gzipSync } from 'node:zlib'
import type { ServiceClient } from '@/lib/supabase/service'

export const SNAPSHOT_BUCKET = 'snapshots'
export const SNAPSHOT_RETENTION_DAYS = 14
const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024

/** Stores a gzipped copy of what we fetched. Best-effort: a failed upload never fails the scrape. */
export async function uploadSnapshot(
  db: ServiceClient,
  companyId: string,
  runId: string,
  body: string,
  type: 'json' | 'html',
): Promise<string | null> {
  if (!body) return null
  const path = `${companyId}/${runId}.${type}.gz`
  const data = gzipSync(Buffer.from(body.slice(0, MAX_SNAPSHOT_BYTES)))
  const { error } = await db.storage.from(SNAPSHOT_BUCKET).upload(path, data, {
    contentType: 'application/gzip',
    upsert: true,
  })
  return error ? null : path
}

/** Deletes snapshots past retention and clears their pointers. Returns how many were removed. */
export async function pruneSnapshots(db: ServiceClient, batchSize = 500): Promise<number> {
  const cutoff = new Date(Date.now() - SNAPSHOT_RETENTION_DAYS * 864e5).toISOString()
  let removed = 0
  for (;;) {
    const { data, error } = await db
      .from('scrape_runs')
      .select('id, snapshot_path')
      .not('snapshot_path', 'is', null)
      .lt('started_at', cutoff)
      .limit(batchSize)
    if (error) throw error
    if (!data?.length) return removed
    const paths = data.map((r) => r.snapshot_path!).filter(Boolean)
    for (let i = 0; i < paths.length; i += 100) {
      await db.storage.from(SNAPSHOT_BUCKET).remove(paths.slice(i, i + 100))
    }
    const { error: updateError } = await db
      .from('scrape_runs')
      .update({ snapshot_path: null })
      .in(
        'id',
        data.map((r) => r.id),
      )
    if (updateError) throw updateError
    removed += paths.length
    if (data.length < batchSize) return removed
  }
}
