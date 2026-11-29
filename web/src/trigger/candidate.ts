import { logger, schemaTask } from '@trigger.dev/sdk'
import { z } from 'zod'
import { parseResume } from '@/lib/candidate/parse'
import { createServiceClient } from '@/lib/supabase/service'
import { llmLimit } from './limits'

/** Reads an uploaded resume into a structured profile; a bad file ends as a user-facing message, not a retry loop. */
export const parseResumeTask = schemaTask({
  id: 'parse-resume',
  schema: z.object({ candidateId: z.string().uuid() }),
  concurrency: llmLimit,
  maxDuration: 180,
  retry: { maxAttempts: 3, minTimeoutInMs: 5_000, maxTimeoutInMs: 60_000, factor: 3 },
  run: async ({ candidateId }) => {
    const result = await parseResume(createServiceClient(), candidateId)
    logger.info('Parsed resume', { candidateId, ...result })
    return result
  },
  onFailure: async ({ payload }) => {
    await createServiceClient()
      .from('candidates')
      .update({ parse_status: 'failed', parse_error: 'Resume parsing is having trouble right now. Fill in your profile below, or try again later.' })
      .eq('id', payload.candidateId)
  },
})
