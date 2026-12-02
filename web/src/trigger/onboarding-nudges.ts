import { logger, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { dueOnboardingNudges, sendOnboardingNudge } from '@/lib/digest/onboarding-nudge-send'
import { emailConfigured } from '@/lib/email/send'
import { createServiceClient } from '@/lib/supabase/service'

export const sendOnboardingNudgeTask = schemaTask({
  id: 'send-onboarding-nudge',
  schema: z.object({ candidateId: z.string().uuid() }),
  concurrency: { total: 5 },
  maxDuration: 60,
  retry: { maxAttempts: 3, minTimeoutInMs: 30_000, maxTimeoutInMs: 300_000, factor: 3 },
  run: async ({ candidateId }) => {
    const result = await sendOnboardingNudge(createServiceClient(), candidateId)
    if (result.status === 'failed') throw new Error(`Onboarding nudge failed: ${result.reason}`)
    if (result.status === 'sent') logger.info('Onboarding nudge sent', { candidateId, stage: result.stage })
    return result
  },
})

/**
 * Hourly at :20: email people who started Hunt and then stalled in onboarding. One email per stage, only after two
 * hours of no progress. Unsubscribed and internal accounts are left out. Finishing setup stops these.
 */
export const onboardingNudges = schedules.task({
  id: 'onboarding-nudges',
  cron: '20 * * * *',
  maxDuration: 300,
  run: async () => {
    if (!emailConfigured()) {
      logger.warn('RESEND_API_KEY not set; skipping onboarding nudges')
      return { queued: 0 }
    }
    const due = await dueOnboardingNudges(createServiceClient())
    for (let i = 0; i < due.length; i += 500) {
      await sendOnboardingNudgeTask.batchTrigger(
        due.slice(i, i + 500).map((d) => ({
          payload: { candidateId: d.candidateId },
          options: { idempotencyKey: `onboarding-nudge:${d.candidateId}:${d.stage}`, idempotencyKeyTTL: '2d' },
        })),
      )
    }
    logger.info('Queued onboarding nudges', { due: due.length })
    return { queued: due.length }
  },
})
