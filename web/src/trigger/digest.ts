import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { selectAll } from '@/lib/db/paginate'
import { isoWeek, sendDigest } from '@/lib/digest/digest'
import { emailConfigured } from '@/lib/email/send'
import { createServiceClient } from '@/lib/supabase/service'
import { matchBeforeEmail } from './match'

export const sendDigestTask = schemaTask({
  id: 'send-digest',
  schema: z.object({ candidateId: z.string().uuid(), week: z.string() }),
  concurrency: { total: 5 },
  maxDuration: 60,
  retry: { maxAttempts: 3, minTimeoutInMs: 30_000, maxTimeoutInMs: 300_000, factor: 3 },
  run: async ({ candidateId, week }) => {
    // The digest lists matches, and nothing matches on a schedule any more, so bring them up to date first.
    await matchBeforeEmail(candidateId, `digest:${candidateId}:${week}`)
    const result = await sendDigest(createServiceClient(), candidateId, week)
    // A Resend failure should retry; sendDigest records it and returns 'failed'.
    if (result.status === 'failed') throw new Error(`Digest failed: ${result.reason}`)
    return result
  },
})

/** Mondays 13:00 UTC: morning on the US east coast, early afternoon in the UK and EU. */
export const weeklyDigest = schedules.task({
  id: 'weekly-digest',
  cron: '0 13 * * 1',
  maxDuration: 300,
  run: async () => {
    if (!emailConfigured()) {
      logger.warn('RESEND_API_KEY not set; skipping weekly digest')
      return { queued: 0 }
    }
    const db = createServiceClient()
    const week = isoWeek()
    const candidates = await selectAll<{ id: string }>(
      (from, to) =>
        db.from('candidates').select('id').eq('email_frequency', 'weekly').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
      100_000,
    )
    for (let i = 0; i < candidates.length; i += 500) {
      await sendDigestTask.batchTrigger(
        candidates.slice(i, i + 500).map((c) => ({
          payload: { candidateId: c.id, week },
          options: { idempotencyKey: `digest:${c.id}:${week}`, idempotencyKeyTTL: '8d' },
        })),
      )
    }
    logger.info('Queued weekly digest', { week, candidates: candidates.length })
    return { queued: candidates.length, week }
  },
})
