import { runs, tasks } from '@trigger.dev/sdk'
import { parseResume } from '@/lib/candidate/parse'
import { needsBrowser } from '@/lib/engine/types'
import { matchCandidate, type MatchOptions } from '@/lib/match/match'
import { createServiceClient } from '@/lib/supabase/service'
import type { parseResumeTask } from '@/trigger/candidate'
import type { matchCandidateTask } from '@/trigger/match'
import type { detectSource } from '@/trigger/detect'
import type { processEmployerSubmission } from '@/trigger/submissions'
import type { evaluateCandidatesNow } from '@/trigger/discover'
import type { enrichJobsNow } from '@/trigger/enrich'
import type { browserScrape, scrapeCompanyTask, scrapeNow } from '@/trigger/scrape'

/**
 * Without Trigger.dev (local dev, or before it's set up) user-facing work runs inline in the
 * request instead, so onboarding never gets stuck waiting on a worker that doesn't exist.
 */
export function runInline(): boolean {
  return !process.env.TRIGGER_SECRET_KEY || process.env.TRIGGER_INLINE === '1'
}

export type DispatchMatchOptions = { reason: MatchOptions['reason']; force?: boolean }

/**
 * Options for the `match-candidate` task. First-run matching is idempotent (the matches page can safely
 * kick it off again if onboarding's enqueue was lost) and is not trailing-debounced: a 1s trailing
 * debounce plus a 4s poll would keep resetting and the run would never start. Profile edits still
 * debounce so a burst of saves becomes one run.
 */
export function matchTriggerOptions(candidateId: string, { reason, force = false }: DispatchMatchOptions, now = Date.now()) {
  // Must match `CANDIDATE_TAG` in trigger/match.ts so scheduled matching skips in-flight first runs.
  const tags = [`candidate:${candidateId}`]
  if (reason === 'onboarding') {
    const key = force ? `onboard-match:${candidateId}:retry:${Math.floor(now / 60_000)}` : `onboard-match:${candidateId}`
    return { idempotencyKey: key, idempotencyKeyTTL: '1h' as const, tags }
  }
  if (reason === 'profile') {
    return { debounce: { key: `match:${candidateId}`, delay: '30s' as const, mode: 'trailing' as const }, tags }
  }
  // "Load new jobs": a double click, or two tabs, in the same minute is one run.
  if (reason === 'nightly') return { idempotencyKey: `load-new-jobs:${candidateId}:${Math.floor(now / 60_000)}`, idempotencyKeyTTL: '2m' as const, tags }
  return { tags }
}

/** Starts matching. On Trigger this only enqueues (fast); inline it runs in this process. */
export async function dispatchMatch(candidateId: string, options: DispatchMatchOptions) {
  if (runInline()) return matchCandidate(createServiceClient(), candidateId, { reason: options.reason })
  return tasks.trigger<typeof matchCandidateTask>('match-candidate', { candidateId, reason: options.reason }, matchTriggerOptions(candidateId, options))
}

export type MatchRunState = 'running' | 'done' | 'failed'

/**
 * Where a match run stands, for a person watching "Load new jobs". `FAILED` only shows once every retry is used up (a
 * retry waiting its turn is still running), so "failed" means it is not going to finish. A status we don't know yet is
 * treated as still running, so a new Trigger status can't be mistaken for a failure.
 */
export function matchRunState(status: string): MatchRunState {
  if (status === 'COMPLETED') return 'done'
  if (['FAILED', 'CRASHED', 'SYSTEM_FAILURE', 'TIMED_OUT', 'CANCELED', 'EXPIRED'].includes(status)) return 'failed'
  return 'running'
}

/**
 * Reads a run for the person who started it. A run that is not theirs (the id is a guess, or from someone else) is
 * reported as failed without saying anything about it, and a lookup that errors is "running" so the next poll tries again.
 */
export async function readMatchRun(candidateId: string, runId: string): Promise<MatchRunState> {
  try {
    const run = await runs.retrieve(runId)
    if (!run.tags?.includes(`candidate:${candidateId}`)) return 'failed'
    return matchRunState(run.status)
  } catch {
    return 'running'
  }
}

/** Keyed on the file so a double-submit parses once but a new upload always parses. */
export async function dispatchParseResume(candidateId: string, resumePath: string) {
  if (runInline()) return parseResume(createServiceClient(), candidateId)
  return tasks.trigger<typeof parseResumeTask>('parse-resume', { candidateId }, { idempotencyKey: `parse:${resumePath}` })
}

/** Triggers the right task for a manual re-run from the admin area. */
export async function dispatchScrape(companyId: string, method: string | null, options: { dryRun?: boolean } = {}) {
  const minute = Math.floor(Date.now() / 60_000)
  if (!method) {
    return tasks.trigger<typeof detectSource>(
      'detect-source',
      { companyId, reason: 'manual' },
      { idempotencyKey: `manual-detect:${companyId}:${minute}` },
    )
  }
  const payload = { companyId, dryRun: options.dryRun ?? false }
  const idempotencyKey = `manual-scrape:${companyId}:${minute}`
  return needsBrowser(method)
    ? tasks.trigger<typeof browserScrape>('browser-scrape', payload, { idempotencyKey })
    : tasks.trigger<typeof scrapeCompanyTask>('scrape-company', payload, { idempotencyKey })
}

export async function dispatchDetect(companyId: string) {
  return tasks.trigger<typeof detectSource>(
    'detect-source',
    { companyId, reason: 'manual' },
    { idempotencyKey: `manual-detect:${companyId}:${Math.floor(Date.now() / 60_000)}` },
  )
}

/** Picks up unevaluated candidates without waiting for the three-hour cron. */
export async function dispatchEvaluateNow() {
  return tasks.trigger<typeof evaluateCandidatesNow>(
    'evaluate-candidates-now',
    { round: 1 },
    { idempotencyKey: `eval-now:${Math.floor(Date.now() / 60_000)}` },
  )
}

/** Enriches these jobs now, ahead of the oldest-first queue. */
export async function dispatchEnrichJobs(ids: string[]) {
  return tasks.trigger<typeof enrichJobsNow>('enrich-jobs-now', { ids }, { idempotencyKey: `enrich-now:${ids.length}:${ids[0]}:${Math.floor(Date.now() / 60_000)}` })
}

/** Claims due companies and fans out real (non-dry-run) scrapes. */
export async function dispatchScrapeNow(options: { markNeverScraped?: boolean } = {}) {
  return tasks.trigger<typeof scrapeNow>(
    'scrape-now',
    { dryRun: false, markNeverScraped: options.markNeverScraped ?? true },
    { idempotencyKey: `scrape-now:${Math.floor(Date.now() / 60_000)}` },
  )
}

/**
 * Checks a person's submitted employer. Without Trigger.dev (or with TRIGGER_INLINE=1) it runs in this process, which
 * needs a machine that can run the engine; in production it goes to the `process-employer-submission` task.
 */
export async function dispatchEmployerSubmission(submissionId: string) {
  if (runInline()) {
    const [{ processSubmission }, { afterSubmissionProcessed }] = await Promise.all([import('@/lib/engine/submissions'), import('./submission-followup')])
    const db = createServiceClient()
    const result = await processSubmission(db, submissionId)
    await afterSubmissionProcessed(db, result)
    return result
  }
  return tasks.trigger<typeof processEmployerSubmission>('process-employer-submission', { submissionId }, { idempotencyKey: `employer-submission:${submissionId}` })
}
