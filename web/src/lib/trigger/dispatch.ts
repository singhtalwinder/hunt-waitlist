import { tasks } from '@trigger.dev/sdk'
import { parseResume } from '@/lib/candidate/parse'
import { needsBrowser } from '@/lib/engine/types'
import { matchCandidate, type MatchOptions } from '@/lib/match/match'
import { createServiceClient } from '@/lib/supabase/service'
import type { parseResumeTask } from '@/trigger/candidate'
import type { matchCandidateTask } from '@/trigger/match'
import type { detectSource } from '@/trigger/detect'
import type { evaluateCandidatesNow } from '@/trigger/discover'
import type { browserScrape, scrapeCompanyTask, scrapeNow } from '@/trigger/scrape'

/**
 * Without Trigger.dev (local dev, or before it's set up) user-facing work runs inline in the
 * request instead, so onboarding never gets stuck waiting on a worker that doesn't exist.
 */
export function runInline(): boolean {
  return !process.env.TRIGGER_SECRET_KEY || process.env.TRIGGER_INLINE === '1'
}

/** Debounced so a burst of profile edits produces one re-match, using the latest profile. */
export async function dispatchMatch(candidateId: string, { reason }: { reason: MatchOptions['reason'] }) {
  if (runInline()) return matchCandidate(createServiceClient(), candidateId, { reason })
  return tasks.trigger<typeof matchCandidateTask>(
    'match-candidate',
    { candidateId, reason },
    { debounce: { key: `match:${candidateId}`, delay: reason === 'onboarding' ? '1s' : '30s', mode: 'trailing' } },
  )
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

/** Claims due companies and fans out real (non-dry-run) scrapes. */
export async function dispatchScrapeNow(options: { markNeverScraped?: boolean } = {}) {
  return tasks.trigger<typeof scrapeNow>(
    'scrape-now',
    { dryRun: false, markNeverScraped: options.markNeverScraped ?? true },
    { idempotencyKey: `scrape-now:${Math.floor(Date.now() / 60_000)}` },
  )
}
