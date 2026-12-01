import { logger, schedules } from '@trigger.dev/sdk'
import { embedPending, enrichPending } from '@/lib/engine/enrich'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

const BATCH = 3000

/**
 * Normalises new and changed jobs, then embeds them for matching. Every 15 minutes, up to 3,000 of each. At about
 * 5 embeddings a second (writes to the vector index serialize) a full batch takes around 10 minutes. The 14-minute
 * cap means a slow run is cut off before the next one starts; nothing is lost, since each job is saved as it's done.
 */
export const enrichJobs = schedules.task({
  id: 'enrich-jobs',
  cron: '*/15 * * * *',
  machine: 'small-1x',
  concurrency: llmLimit,
  maxDuration: 840,
  run: async () => {
    const db = createServiceClient()
    const stats = await enrichPending(db, BATCH)
    const embedded = await embedPending(db, BATCH)
    logger.info('Enrichment finished', { ...stats, embedded })
    return { ...stats, embedded }
  },
})
