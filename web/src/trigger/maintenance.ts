import { logger, schedules } from '@trigger.dev/sdk'
import { pruneSnapshots } from '@/lib/engine/snapshot'
import { verifyPendingJobs } from '@/lib/engine/verify'
import { createServiceClient } from '@/lib/supabase/service'

/** Confirms that jobs missing from listings are really gone before closing them. */
export const verifyDelist = schedules.task({
  id: 'verify-delist',
  cron: '20 * * * *',
  maxDuration: 900,
  // A failed run is picked up by the next hourly one; retrying re-checks hundreds of URLs for nothing (it did, three times).
  retry: { maxAttempts: 1 },
  run: async () => {
    const stats = await verifyPendingJobs(createServiceClient(), 400)
    logger.info('Verify-delist finished', { ...stats })
    return stats
  },
})

export const pruneSnapshotsTask = schedules.task({
  id: 'prune-snapshots',
  cron: '30 3 * * *',
  maxDuration: 600,
  run: async () => {
    const db = createServiceClient()
    const removed = await pruneSnapshots(db)
    const cutoff = new Date(Date.now() - 60 * 864e5).toISOString()
    const { count } = await db.from('scrape_runs').delete({ count: 'exact' }).lt('started_at', cutoff)
    return { snapshotsRemoved: removed, runsDeleted: count ?? 0 }
  },
})
