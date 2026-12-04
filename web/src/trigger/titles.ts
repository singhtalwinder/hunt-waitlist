import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { aiConfigured } from '@/lib/ai/models'
import { labelPendingTitles } from '@/lib/engine/titles/label'
import { createServiceClient } from '@/lib/supabase/service'

// The API returns at most 1000 rows per call, so a larger batch would never read as "full" and stop chaining.
const BATCH = 1000
const FOLLOWUPS = 100

/**
 * Labels job titles the word rules cannot place, so matching knows what "Planner/Buyer" or "Conseiller juridique" is
 * without anyone growing a list. Every 10 minutes, newest titles first. Cheap: a batch of 40 titles is one call.
 */
export const labelTitlesTask = schedules.task({
  id: 'label-titles',
  cron: '*/10 * * * *',
  machine: 'small-1x',
  maxDuration: 60,
  run: async () => {
    await labelTitlesNow.trigger({ round: 1 }, { queue: 'title-labels' })
    return { queued: true }
  },
})

/** One batch of unlabelled titles. Starts the next round while there is work; a batch that labels nothing stops it. */
export const labelTitlesNow = schemaTask({
  id: 'label-titles-now',
  schema: z.object({ round: z.number().int().min(1).max(FOLLOWUPS).optional() }),
  machine: 'small-1x',
  maxDuration: 540,
  queue: { name: 'title-labels', concurrencyLimit: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ round = 1 }) => {
    if (!aiConfigured()) return { skipped: 'ai not configured', round }
    const stats = await labelPendingTitles(createServiceClient(), { limit: BATCH, concurrency: 6, deadlineMs: 480_000 })
    logger.info('Titles labelled', { round, ...stats })
    if (stats.labelled + stats.byRules > 0 && stats.picked >= BATCH && round < FOLLOWUPS) {
      await labelTitlesNow.trigger({ round: round + 1 }, { delay: '10s' })
    }
    return { round, ...stats }
  },
})
