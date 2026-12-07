import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { selectAll } from '@/lib/db/paginate'
import { sendMatchAlert } from '@/lib/digest/alert'
import { dueForAlert } from '@/lib/digest/alert-due'
import { emailConfigured } from '@/lib/email/send'
import { createServiceClient } from '@/lib/supabase/service'
import { matchBeforeEmail } from './match'

export const sendMatchAlertTask = schemaTask({
  id: 'send-match-alert',
  schema: z.object({ candidateId: z.string().uuid(), slot: z.string() }),
  concurrency: { total: 5 },
  maxDuration: 60,
  retry: { maxAttempts: 3, minTimeoutInMs: 30_000, maxTimeoutInMs: 300_000, factor: 3 },
  run: async ({ candidateId, slot }) => {
    // Matching only happens when someone asks or right before this email, so find what is new before deciding whether to send.
    await matchBeforeEmail(candidateId, `alert:${candidateId}:${slot}`)
    const result = await sendMatchAlert(createServiceClient(), candidateId, slot)
    // A Resend failure retries; the idempotency key keeps a retry from double-sending, and nothing is marked as sent.
    if (result.status === 'failed') throw new Error(`Match alert failed: ${result.reason}`)
    if (result.status === 'sent') logger.info('Match alert sent', { candidateId, slot, items: result.items })
    return result
  },
})

/**
 * Hourly at :05: email the new-matches alert to everyone for whom it is 9am or 6pm where they live (their home country,
 * since we store no timezone). Each send matches that person first (see `matchBeforeEmail`), and the email itself says
 * nothing unless matches appeared since their last one. There is no other scheduled matching.
 */
export const matchAlerts = schedules.task({
  id: 'match-alerts',
  cron: '5 * * * *',
  maxDuration: 300,
  run: async () => {
    if (!emailConfigured()) {
      logger.warn('RESEND_API_KEY not set; skipping match alerts')
      return { queued: 0 }
    }
    const db = createServiceClient()
    const candidates = await selectAll<{ id: string; preferences: unknown }>(
      (from, to) => db.from('candidates').select('id, preferences').eq('notify_when_matches', true).not('onboarding_completed_at', 'is', null).order('id').range(from, to),
      100_000,
    )
    const { due, unplaced } = dueForAlert(candidates, new Date())
    for (let i = 0; i < due.length; i += 500) {
      await sendMatchAlertTask.batchTrigger(
        due.slice(i, i + 500).map((d) => ({
          payload: d,
          options: { idempotencyKey: `match-alert:${d.candidateId}:${d.slot}`, idempotencyKeyTTL: '12h' },
        })),
      )
    }
    if (unplaced) logger.warn('Skipped match alerts for people with no known location', { unplaced })
    logger.info('Queued match alerts', { subscribed: candidates.length, due: due.length })
    return { queued: due.length }
  },
})
