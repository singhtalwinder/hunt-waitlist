import { logger, runs, schedules, schemaTask } from '@trigger.dev/sdk'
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
    // This is where "let me know when there's more" gets answered. A mail problem must not fail (and so retry) the
    // match run, which has already succeeded; the request stays on and tries again on the next scheduled run.
    if (reason === 'nightly') {
      const alert = await sendMatchAlert(db, candidateId, new Date().toISOString().slice(0, 10)).catch((err) => ({ status: 'failed' as const, reason: String(err) }))
      if (alert.status !== 'none' && alert.status !== 'skipped') logger.info('Match alert', { candidateId, ...alert })
    }
    return result
  },
})

const MATCH_INTERVAL_MS = 30 * 60_000
const CANDIDATE_TAG = 'candidate:'

/**
 * Candidates that already have a scheduled match run queued or executing. Skipping them keeps a backlog from stacking a
 * second run (and a second round of model calls) on top of one that hasn't finished. If the lookup fails we carry on
 * without it: a duplicate run only wastes model calls, since matches are unique per candidate and job.
 */
async function candidatesInFlight(): Promise<Set<string>> {
  const busy = new Set<string>()
  try {
    for await (const run of runs.list({ taskIdentifier: 'match-candidate', status: ['QUEUED', 'DEQUEUED', 'EXECUTING', 'WAITING', 'DELAYED', 'PENDING_VERSION'] })) {
      for (const tag of run.tags ?? []) if (tag.startsWith(CANDIDATE_TAG)) busy.add(tag.slice(CANDIDATE_TAG.length))
    }
  } catch (err) {
    logger.warn('Could not list in-flight match runs', { error: String(err) })
  }
  return busy
}

/**
 * Every 30 minutes: score each onboarded candidate against jobs that appeared since their last run. (The `nightly`
 * reason name is kept as it is stored/typed elsewhere; it now just means "scheduled run".) Jobs a candidate already
 * has a match for are excluded, so a run with nothing new is cheap and makes no model calls.
 */
export const matchAll = schedules.task({
  id: 'match-all',
  cron: '*/30 * * * *',
  maxDuration: 300,
  run: async () => {
    const db = createServiceClient()
    const all = await selectAll<{ id: string }>(
      (from, to) => db.from('candidates').select('id').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
      100_000,
    )
    const busy = await candidatesInFlight()
    const candidates = all.filter((c) => !busy.has(c.id))
    // The idempotency key was per day, which would have dropped every run after the first. Key on the 30-minute slot instead.
    const slot = Math.floor(Date.now() / MATCH_INTERVAL_MS)
    for (let i = 0; i < candidates.length; i += 500) {
      await matchCandidateTask.batchTrigger(
        candidates.slice(i, i + 500).map((c) => ({
          payload: { candidateId: c.id, reason: 'nightly' as const },
          options: { idempotencyKey: `scheduled-match:${c.id}:${slot}`, idempotencyKeyTTL: '1h', tags: [`${CANDIDATE_TAG}${c.id}`] },
        })),
      )
    }
    logger.info('Queued scheduled matching', { candidates: candidates.length, skippedInFlight: all.length - candidates.length })
    return { candidates: candidates.length, skippedInFlight: all.length - candidates.length }
  },
})
