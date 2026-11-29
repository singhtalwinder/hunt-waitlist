import { logger, schedules } from '@trigger.dev/sdk'
import { embedPending, enrichPending } from '@/lib/engine/enrich'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

/** Normalises new and changed jobs, then embeds them for matching. */
export const enrichJobs = schedules.task({
  id: 'enrich-jobs',
  cron: '5,35 * * * *',
  machine: 'small-1x',
  concurrency: llmLimit,
  maxDuration: 1200,
  run: async () => {
    const db = createServiceClient()
    const stats = await enrichPending(db, 1500)
    const embedded = await embedPending(db, 1500)
    logger.info('Enrichment finished', { ...stats, embedded })
    return { ...stats, embedded }
  },
})
