import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { aiConfigured } from '@/lib/ai/models'
import { extractPendingJobFacts } from '@/lib/engine/facts/run'
import { createServiceClient } from '@/lib/supabase/service'

const BATCH = 600
const FOLLOWUPS = 250

/**
 * Reads new postings with the fast model (languages, time zone, visa stance, level) so matching can use them. Every 10
 * minutes, up to 600 jobs, newest first. While a backfill is already running, this just queues behind it (one worker).
 */
export const extractJobFactsTask = schedules.task({
  id: 'extract-job-facts',
  cron: '*/10 * * * *',
  machine: 'small-1x',
  maxDuration: 60,
  run: async () => {
    await extractJobFactsNow.trigger({ round: 1 }, { queue: 'job-facts' })
    return { queued: true }
  },
})

/**
 * One batch of unread postings. If the queue still has work it starts the next round; a zero-save batch (model down)
 * stops so we don't loop on a failing provider. One worker at a time, so the schedule and a manual backfill cannot
 * read the same posting twice.
 */
export const extractJobFactsNow = schemaTask({
  id: 'extract-job-facts-now',
  schema: z.object({ round: z.number().int().min(1).max(FOLLOWUPS).optional() }),
  machine: 'small-1x',
  maxDuration: 540,
  queue: { name: 'job-facts', concurrencyLimit: 1 },
  retry: { maxAttempts: 1 },
  run: async ({ round = 1 }) => {
    if (!aiConfigured()) return { skipped: 'ai not configured', round }
    const stats = await extractPendingJobFacts(createServiceClient(), { limit: BATCH, concurrency: 10, deadlineMs: 480_000 })
    logger.info('Job facts extracted', { round, ...stats })
    if (stats.saved > 0 && stats.claimed >= BATCH && round < FOLLOWUPS) {
      await extractJobFactsNow.trigger({ round: round + 1 }, { delay: '15s' })
    }
    return { round, ...stats }
  },
})
