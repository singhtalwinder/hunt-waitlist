import { logger, tasks } from '@trigger.dev/sdk'
import { track } from '@/lib/analytics/track'
import { domainTld, type SubmissionResult } from '@/lib/engine/submissions'
import { needsBrowser } from '@/lib/engine/types'
import type { ServiceClient } from '@/lib/supabase/service'
import type { matchCandidateTask } from '@/trigger/match'
import type { browserScrape, scrapeCompanyTask } from '@/trigger/scrape'

/**
 * Newly scraped jobs are normalised and embedded by the 15-minute enrichment run (a full batch can take ~10 minutes), and a
 * match only sees jobs that already have an embedding. Matching sooner than this finds nothing new.
 */
export const MATCH_DELAY = '30m'

/**
 * What happens once a submission has been checked: the analytics event (status and top-level domain only, never the URL)
 * and, when a company went live, its first scrape and a re-match for the person who added it. Nothing here throws.
 */
export async function afterSubmissionProcessed(db: ServiceClient, result: SubmissionResult): Promise<void> {
  if (result.skipped) return
  await track(db, { name: 'employer_submitted', userId: result.userId, properties: { status: result.status, tld: domainTld(result.domain) } }).catch(() => undefined)
  if (result.status !== 'added' || !result.companyId) return

  // Without a Trigger.dev project (local dev) there is no worker to hand the scrape to; the due-scrape schedule picks it up.
  if (!process.env.TRIGGER_SECRET_KEY) return
  const companyId = result.companyId
  try {
    const { data: source } = await db.from('company_sources').select('method').eq('company_id', companyId).maybeSingle()
    const payload = { companyId }
    const options = { idempotencyKey: `post-submission:${companyId}:${Math.floor(Date.now() / 60_000)}` }
    if (source && needsBrowser(source.method)) await tasks.trigger<typeof browserScrape>('browser-scrape', payload, options)
    else await tasks.trigger<typeof scrapeCompanyTask>('scrape-company', payload, options)
  } catch (err) {
    logger.warn('Could not start the first scrape for a submitted employer', { companyId, error: String(err) })
  }

  if (!result.candidateId) return
  try {
    // The new jobs have to be scraped and embedded first, so this runs later. If it misses, "Load new jobs" or the next email's match picks them up.
    await tasks.trigger<typeof matchCandidateTask>(
      'match-candidate',
      { candidateId: result.candidateId, reason: 'manual' },
      { delay: MATCH_DELAY, idempotencyKey: `submission-match:${companyId}:${result.candidateId}`, idempotencyKeyTTL: '1d', tags: [`candidate:${result.candidateId}`] },
    )
  } catch (err) {
    logger.warn('Could not queue a re-match after an added employer', { candidateId: result.candidateId, error: String(err) })
  }
}
