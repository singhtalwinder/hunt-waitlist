import { logger, runs, schedules, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { selectAll } from '@/lib/db/paginate'
import { matchCandidate } from '@/lib/match/match'
import { candidatesWithNewJobs, NEW_JOBS_MIN_GAP_MS } from '@/lib/match/new-jobs'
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
    return result
  },
})

const MATCH_INTERVAL_MS = 6 * 60 * 60_000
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
 * Every 15 minutes: match anyone whose countries got new jobs since their last run (at most every 2 hours each), so a
 * new posting reaches its people within a few hours instead of waiting for the 6-hour pass.
 */
export const matchNewJobs = schedules.task({
  id: 'match-new-jobs',
  cron: '7,22,37,52 * * * *',
  maxDuration: 300,
  run: async () => {
    const due = await candidatesWithNewJobs(createServiceClient())
    if (!due.length) return { queued: 0 }
    const busy = await candidatesInFlight()
    const candidates = due.filter((id) => !busy.has(id))
    const slot = Math.floor(Date.now() / NEW_JOBS_MIN_GAP_MS)
    for (let i = 0; i < candidates.length; i += 500) {
      await matchCandidateTask.batchTrigger(
        candidates.slice(i, i + 500).map((id) => ({
          payload: { candidateId: id, reason: 'nightly' as const },
          options: { idempotencyKey: `new-jobs-match:${id}:${slot}`, idempotencyKeyTTL: '3h', tags: [`${CANDIDATE_TAG}${id}`] },
        })),
      )
    }
    logger.info('Queued matching for new jobs', { due: due.length, queued: candidates.length })
    return { queued: candidates.length, skippedInFlight: due.length - candidates.length }
  },
})

/**
 * Every 6 hours: the backstop for anyone `match-new-jobs` didn't reach (no countries picked, never matched, or a quiet
 * market). Someone matched within the last 6 hours is skipped. (The `nightly` reason name is kept as it is stored/typed
 * elsewhere; it now just means "scheduled run".) Jobs a candidate already has a match for are excluded, so a run with
 * nothing new is cheap and makes no model calls.
 */
export const matchAll = schedules.task({
  id: 'match-all',
  cron: '0 */6 * * *',
  maxDuration: 300,
  run: async () => {
    const db = createServiceClient()
    const all = await selectAll<{ id: string; last_matched_at: string | null }>(
      (from, to) => db.from('candidates').select('id, last_matched_at').not('onboarding_completed_at', 'is', null).order('id').range(from, to),
      100_000,
    )
    const busy = await candidatesInFlight()
    // A little under 6 hours, so a run that finished just after the last pass isn't skipped twice.
    const recent = Date.now() - MATCH_INTERVAL_MS + 30 * 60_000
    const candidates = all.filter((c) => !busy.has(c.id) && !(c.last_matched_at && Date.parse(c.last_matched_at) > recent))
    // The idempotency key was per day, which would have dropped every run after the first. Key on the 6-hour slot instead.
    const slot = Math.floor(Date.now() / MATCH_INTERVAL_MS)
    for (let i = 0; i < candidates.length; i += 500) {
      await matchCandidateTask.batchTrigger(
        candidates.slice(i, i + 500).map((c) => ({
          payload: { candidateId: c.id, reason: 'nightly' as const },
          options: { idempotencyKey: `scheduled-match:${c.id}:${slot}`, idempotencyKeyTTL: '7h', tags: [`${CANDIDATE_TAG}${c.id}`] },
        })),
      )
    }
    logger.info('Queued scheduled matching', { candidates: candidates.length, skipped: all.length - candidates.length })
    return { candidates: candidates.length, skipped: all.length - candidates.length }
  },
})
