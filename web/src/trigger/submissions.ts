import { logger, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { closeBrowser } from '@/lib/engine/browser'
import { databaseHealthy } from '@/lib/engine/discovery/backfill'
import { processSubmission } from '@/lib/engine/submissions'
import { afterSubmissionProcessed } from '@/lib/trigger/submission-followup'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * Checks an employer a candidate pasted into "add my employer": dedupes it, adds it as a candidate and evaluates it straight
 * away with the browser, model and AI-guided agent (a person told us it matters). A bad site is a status on the row, never a
 * failure; one attempt only, since a retry would repeat a slow check the person is already waiting on.
 */
export const processEmployerSubmission = schemaTask({
  id: 'process-employer-submission',
  schema: z.object({ submissionId: z.string().uuid() }),
  machine: 'medium-1x',
  maxDuration: 600,
  retry: { maxAttempts: 1 },
  queue: { name: 'employer-submissions', concurrencyLimit: 2 },
  run: async ({ submissionId }) => {
    const db = createServiceClient()
    try {
      // Same rule as scheduled discovery: don't pile work onto a database that isn't answering. The row stays `pending`
      // and shows as "taking longer than usual"; the person can submit again.
      if (!(await databaseHealthy(db, 20_000))) {
        logger.warn('Database not responding; marking the submission failed', { submissionId })
        await markFailed(submissionId, 'We’re having trouble right now. Try again in a while.')
        return { skipped: true as const, reason: 'database unhealthy' }
      }
      const result = await processSubmission(db, submissionId)
      logger.info('Processed employer submission', { submissionId, ...(result.skipped ? result : { status: result.status, jobsFound: result.jobsFound, companyId: result.companyId }) })
      await afterSubmissionProcessed(db, result)
      return result.skipped ? result : { status: result.status, jobsFound: result.jobsFound, companyId: result.companyId }
    } finally {
      await closeBrowser()
    }
  },
  // A run killed by the time limit or a crash would leave the row on "Checking…" forever.
  onFailure: async ({ payload }) => {
    await markFailed(payload.submissionId, 'Something went wrong on our side. Try again in a while.')
  },
})

async function markFailed(submissionId: string, detail: string) {
  await createServiceClient()
    .from('employer_submissions')
    .update({ status: 'failed', detail, checked_at: new Date().toISOString() })
    .eq('id', submissionId)
    .in('status', ['pending', 'checking'])
}
