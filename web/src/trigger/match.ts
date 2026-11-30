import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { selectAll } from '@/lib/db/paginate'
import { sendMatchAlert } from '@/lib/digest/alert'
import { matchCandidate } from '@/lib/match/match'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

export const matchCandidateTask = schemaTask({
  id: 'match-candidate',
  schema: z.object({
    candidateId: z.string().uuid(),
    reason: z.enum(['onboarding', 'profile', 'nightly', 'manual']),
  }),
  concurrency: llmLimit,
  maxDuration: 300,
  retry: { maxAttempts: 3, minTimeoutInMs: 10_000, maxTimeoutInMs: 120_000, factor: 3 },
  run: async ({ candidateId, reason }) => {
    const db = createServiceClient()
    const result = await matchCandidate(db, candidateId, { reason })
    logger.info('Matched candidate', { ...result })
    // New jobs arrive overnight, so this is where "let me know when there's more" gets answered. A mail problem must
    // not fail (and so retry) the match run, which has already succeeded; the request stays on and tries again tomorrow.
    if (reason === 'nightly') {
      const alert = await sendMatchAlert(db, candidateId, new Date().toISOString().slice(0, 10)).catch((err) => ({ status: 'failed' as const, reason: String(err) }))
      if (alert.status !== 'none' && alert.status !== 'skipped') logger.info('Match alert', { candidateId, ...alert })
    }
    return result
  },
})

/** Nightly: score each onboarded candidate against jobs that appeared since their last run. */
export const matchAll = schedules.task({
  id: 'match-all',
  cron: '0 2 * * *',
  maxDuration: 300,
  run: async () => {
    const db = createServiceClient()
    const candidates = await selectAll<{ id: string }>(
      (from, to) => db.from('candidates').select('id').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
      100_000,
    )
    const day = new Date().toISOString().slice(0, 10)
    for (let i = 0; i < candidates.length; i += 500) {
      await matchCandidateTask.batchTrigger(
        candidates.slice(i, i + 500).map((c) => ({
          payload: { candidateId: c.id, reason: 'nightly' as const },
          options: { idempotencyKey: `nightly-match:${c.id}:${day}`, idempotencyKeyTTL: '2d' },
        })),
      )
    }
    logger.info('Queued nightly matching', { candidates: candidates.length })
    return { candidates: candidates.length }
  },
})
