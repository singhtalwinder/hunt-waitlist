import { logger, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { matchCandidate } from '@/lib/match/match'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

/**
 * Matching has no schedule of its own: it runs when someone asks for it (onboarding, a profile edit, "Load new jobs" on
 * the matches page) and right before we email someone their matches (see `matchBeforeEmail`). Every run only scores
 * jobs the person has no match for yet, so a run with nothing new makes no model calls. (The `nightly` reason name is
 * kept because it is stored and typed elsewhere; it now just means "an incremental run".)
 */
/** Seconds a run may take before Trigger.dev stops it. */
const MATCH_MAX_DURATION_S = 300

export const matchCandidateTask = schemaTask({
  id: 'match-candidate',
  schema: z.object({
    candidateId: z.string().uuid(),
    reason: z.enum(['onboarding', 'profile', 'nightly', 'manual']),
  }),
  concurrency: llmLimit,
  maxDuration: MATCH_MAX_DURATION_S,
  retry: { maxAttempts: 3, minTimeoutInMs: 10_000, maxTimeoutInMs: 120_000, factor: 3 },
  run: async ({ candidateId, reason }) => {
    const db = createServiceClient()
    const result = await matchCandidate(db, candidateId, { reason })
    logger.info('Matched candidate', { ...result })
    // Past this share of the limit a bigger list or a slow model call would get the run cut off and retried.
    if ((result.durationMs ?? 0) > MATCH_MAX_DURATION_S * 1000 * 0.7) {
      logger.warn('Match run is close to its time limit', { candidateId, durationMs: result.durationMs, limitMs: MATCH_MAX_DURATION_S * 1000, shortlisted: result.shortlisted })
    }
    return result
  },
})

/**
 * Brings someone's matches up to date, and waits for it, so an email never goes out ahead of the matches it describes.
 * Call from inside a task. `key` ties the run to one send (e.g. the alert slot), so a retried send
 * reuses it instead of matching twice. A failed match is logged and not thrown: the email still goes out with the
 * matches that exist, which is better than skipping it.
 */
export async function matchBeforeEmail(candidateId: string, key: string): Promise<void> {
  try {
    const run = await matchCandidateTask.triggerAndWait(
      { candidateId, reason: 'nightly' },
      { idempotencyKey: `email-match:${key}`, idempotencyKeyTTL: '1d', tags: [`candidate:${candidateId}`] },
    )
    if (!run.ok) logger.warn('Match before email failed; sending with existing matches', { candidateId, key, error: String(run.error) })
  } catch (err) {
    logger.warn('Match before email could not run; sending with existing matches', { candidateId, key, error: String(err) })
  }
}
