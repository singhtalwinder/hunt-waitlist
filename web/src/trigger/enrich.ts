import { logger, schedules, task } from '@trigger.dev/sdk'
import { aiConfigured, embeddingModelId } from '@/lib/ai/models'
import { loadEmbedFilters } from '@/lib/engine/embed-filter'
import { collectEmbeddingBatches, embedDailyCap, submitEmbeddingBatches } from '@/lib/engine/embeddings'
import { enrichPending } from '@/lib/engine/enrich'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

/** Jobs one run enriches, and the most it sends for embedding (in batches of up to 1,000). */
const BATCH = 3000
/** How long enrichment may start new jobs: leaves the rest of the 14 minutes for loading filters and sending batches. */
const ENRICH_MS = 10 * 60_000

/**
 * Normalises new and changed jobs every 15 minutes (up to 3,000), then sends the ones a candidate could be shown to the
 * Batch API for embedding. The vectors come back through `collect-embeddings`. Enrichment is the slow half: it is
 * what the time limit is for. Enrichment stops starting jobs after 10 minutes so the run finishes and sends the batch
 * for embedding; a run killed at the 14-minute cap never got that far (54 of 97 runs on Dec 7). Nothing is lost either
 * way, since each job is saved as it's done and the rest wait for the next run.
 */
export const enrichJobs = schedules.task({
  id: 'enrich-jobs',
  cron: '*/15 * * * *',
  machine: 'small-1x',
  concurrency: llmLimit,
  maxDuration: 840,
  run: async () => {
    const db = createServiceClient()
    const stats = await enrichPending(db, BATCH, { deadline: Date.now() + ENRICH_MS })
    if (!aiConfigured()) return { ...stats, embedding: 'ai not configured' }
    const filters = await loadEmbedFilters(db)
    if (!filters) {
      logger.warn('Could not read candidates; not sending jobs for embedding')
      return { ...stats, embedding: 'candidates unreadable' }
    }
    const embedding = await submitEmbeddingBatches(db, { limit: BATCH, dailyCap: embedDailyCap(), filters })
    logger.info('Enrichment finished', { ...stats, model: embeddingModelId(), candidateFilters: filters.length, ...embedding })
    return { ...stats, ...embedding }
  },
})

/**
 * Stores the vectors of finished embedding batches. Writing a vector is slow (the vector index serializes writes), so a
 * run stops before its time is up and the next one picks up where it left off. One at a time, so two runs never write the
 * same batch.
 */
export const collectEmbeddingsTask = schedules.task({
  id: 'collect-embeddings',
  cron: '*/10 * * * *',
  machine: 'small-1x',
  maxDuration: 600,
  queue: { name: 'collect-embeddings', concurrencyLimit: 1 },
  run: async () => {
    if (!aiConfigured()) return { skipped: 'ai not configured' }
    const stats = await collectEmbeddingBatches(createServiceClient(), { deadlineMs: 480_000 })
    logger.info('Embedding batches collected', { model: embeddingModelId(), ...stats })
    return stats
  },
})

/**
 * Enriches exactly the jobs an admin picked, now, instead of waiting their turn in the oldest-first queue. The next
 * scheduled run sends them for embedding.
 */
export const enrichJobsNow = task({
  id: 'enrich-jobs-now',
  machine: 'small-1x',
  maxDuration: 840,
  queue: { name: 'enrich-jobs-now', concurrencyLimit: 1 },
  run: async (payload: { ids: string[] }) => {
    const stats = await enrichPending(createServiceClient(), payload.ids.length, { ids: payload.ids })
    logger.info('Enrichment of picked jobs finished', { picked: payload.ids.length, ...stats })
    return stats
  },
})
