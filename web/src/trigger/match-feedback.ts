import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { dueMatchFeedback, MATCH_FEEDBACK_IDEMPOTENCY, sendMatchFeedback } from '@/lib/digest/match-feedback-send'
import { emailConfigured } from '@/lib/email/send'
import { createServiceClient } from '@/lib/supabase/service'

export const sendMatchFeedbackTask = schemaTask({
  id: 'send-match-feedback',
  schema: z.object({ candidateId: z.string().uuid() }),
  concurrency: { total: 5 },
  maxDuration: 60,
  retry: { maxAttempts: 3, minTimeoutInMs: 30_000, maxTimeoutInMs: 300_000, factor: 3 },
  run: async ({ candidateId }) => {
    const result = await sendMatchFeedback(createServiceClient(), candidateId)
    if (result.status === 'failed') throw new Error(`Match feedback failed: ${result.reason}`)
    // The delayed trigger can land a few seconds early; retry until the five minutes have passed.
    if (result.reason === 'too soon') throw new Error('Match feedback not due yet')
    if (result.status === 'sent') logger.info('Match feedback sent', { candidateId })
    return result
  },
})

/**
 * Every five minutes: send the founder check-in to anyone who saw real job cards at least five minutes ago and has
 * not been asked. The matches page also queues a delayed task at the moment the list renders; this cron is the backstop
 * if that enqueue was lost. Unsubscribed and internal accounts are left out.
 */
export const matchFeedback = schedules.task({
  id: 'match-feedback',
  cron: '*/5 * * * *',
  maxDuration: 300,
  run: async () => {
    if (!emailConfigured()) {
      logger.warn('RESEND_API_KEY not set; skipping match feedback')
      return { queued: 0 }
    }
    const due = await dueMatchFeedback(createServiceClient())
    for (let i = 0; i < due.length; i += 500) {
      await sendMatchFeedbackTask.batchTrigger(
        due.slice(i, i + 500).map((candidateId) => ({
          payload: { candidateId },
          options: { idempotencyKey: MATCH_FEEDBACK_IDEMPOTENCY(candidateId), idempotencyKeyTTL: '30d' },
        })),
      )
    }
    logger.info('Queued match feedback', { due: due.length })
    return { queued: due.length }
  },
})
