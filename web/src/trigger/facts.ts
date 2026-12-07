import { logger, schedules, schemaTask, task } from '@trigger.dev/sdk'
import { z } from 'zod'
import { aiConfigured, fastModelId } from '@/lib/ai/models'
import { loadMarketDemand } from '@/lib/engine/discovery/run'
import { collectJobFactsBatches, MAX_BATCH_SIZE, submitJobFactsBatch } from '@/lib/engine/facts/batch'
import { extractPendingJobFacts } from '@/lib/engine/facts/run'
import { createServiceClient } from '@/lib/supabase/service'

const BATCH = 600
const FOLLOWUPS = 250

/** Most postings one manual batch may claim in a rolling day. Matching reads shortlisted postings regardless. */
function dailyCap(): number {
  const n = Number(process.env.JOB_FACTS_DAILY_CAP)
  return Number.isFinite(n) && n >= 0 ? n : 5000
}

/**
 * Not scheduled: postings are read when matching shortlists them, and only then. The hourly reader that used to run
 * this read thousands of postings a day ahead of time that no candidate was ever shortlisted for.
 *
 * Start it from the dashboard to read a backlog cheaply, through the Batch API (half price; answers within hours). Only
 * postings in countries that candidates picked are read, newest first, up to a daily cap. If the market data can't be
 * read, nothing is sent rather than everything.
 */
export const submitJobFactsTask = task({
  id: 'submit-job-facts',
  machine: 'small-1x',
  maxDuration: 120,
  run: async () => {
    if (!aiConfigured()) return { skipped: 'ai not configured' }
    const db = createServiceClient()
    const demand = await loadMarketDemand(db)
    const countries = [...demand.keys()]
    if (!countries.length) {
      logger.warn('No countries with demand (or market health unavailable); not sending postings')
      return { skipped: 'no demanded countries' }
    }
    const stats = await submitJobFactsBatch(db, { limit: MAX_BATCH_SIZE, dailyCap: dailyCap(), countries })
    logger.info('Job facts batch submitted', { model: fastModelId(), countries: countries.length, ...stats })
    return { countries: countries.length, ...stats }
  },
})

/**
 * Collects the answers of finished batches. Cheap: it only asks Google for status and writes what came back. It does
 * nothing once no batch is out, so it can stay scheduled while manual batches are possible.
 */
export const collectJobFactsTask = schedules.task({
  id: 'collect-job-facts',
  cron: '*/10 * * * *',
  machine: 'small-1x',
  maxDuration: 300,
  run: async () => {
    if (!aiConfigured()) return { skipped: 'ai not configured' }
    const stats = await collectJobFactsBatches(createServiceClient())
    logger.info('Job facts batches collected', { model: fastModelId(), ...stats })
    return stats
  },
})

/**
 * Manual backfill: reads postings one call at a time at full price (twice the batch rate, but answers at once). It is
 * not scheduled, since the hourly batch covers new postings; start it from the dashboard only to read a country now.
 * Each round takes a batch of unread postings and, while the queue still has work, queues the next; a round that saves
 * nothing (model down) stops, so a failing provider is not looped on. Both this and the batch submit claim a posting
 * before reading it, so the two never read the same one twice.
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
    logger.info('Job facts extracted', { round, model: fastModelId(), ...stats })
    if (stats.saved > 0 && stats.claimed >= BATCH && round < FOLLOWUPS) {
      await extractJobFactsNow.trigger({ round: round + 1 }, { delay: '15s' })
    }
    return { round, ...stats }
  },
})
