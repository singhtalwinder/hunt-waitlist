import { logger, schedules } from '@trigger.dev/sdk'
import { composeDrafts, jobTweetEmail } from '@/lib/social/job-tweet'
import { getNewRoles } from '@/lib/social/new-roles'
import { postEmailConfigured, sendPostEmail } from '@/lib/social/send'
import { planSegments } from '@/lib/social/segments'
import { createServiceClient } from '@/lib/supabase/service'

const HOUR_MS = 3600_000

function recipients(): string[] {
  return (process.env.TWEET_EMAIL || process.env.ALERT_EMAIL || '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
}

/**
 * Every hour on the hour: email ready-to-post long-post drafts of the roles Hunt found in the previous full hour,
 * each ending with the hunt.careers call to action. One draft covers everything; others cover the busiest countries,
 * US states and industries of the hour. The window is fixed by the scheduled time (not "now"), so a retry rebuilds the
 * same drafts and the Resend idempotency key stops them being sent twice. Hours with too few roles send nothing.
 * Sends with `TWEET_RESEND_API_KEY` rather than the shared key, so it never enables candidate-facing email.
 */
export const hourlyJobTweet = schedules.task({
  id: 'hourly-job-tweet',
  cron: '0 * * * *',
  maxDuration: 120,
  run: async (payload) => {
    const to = recipients()
    if (!to.length) return { sent: false, reason: 'TWEET_EMAIL / ALERT_EMAIL not set' }
    if (!postEmailConfigured()) return { sent: false, reason: 'TWEET_RESEND_API_KEY not set' }

    const until = new Date(Math.floor(payload.timestamp.getTime() / HOUR_MS) * HOUR_MS)
    const since = new Date(until.getTime() - HOUR_MS)

    const { total, scanned, pool } = await getNewRoles(createServiceClient(), since, until)
    const segments = planSegments(pool, total, scanned < total)
    const drafts = composeDrafts(segments, until.getTime())
    if (!drafts.length) {
      logger.info('Not enough new roles for a post', { total, scanned, eligible: pool.length, since: since.toISOString() })
      return { sent: false, reason: 'not enough new roles', total, eligible: pool.length }
    }

    const slotLabel = `${until.toISOString().slice(11, 16)} UTC`
    const email = jobTweetEmail(drafts, { slotLabel, totalNew: total })
    const result = await sendPostEmail({ to, ...email, idempotencyKey: `job-tweet:${until.toISOString()}` })
    // A Resend failure should retry; the idempotency key makes that safe.
    if (!result.sent) throw new Error(`Post email failed: ${result.reason}`)
    logger.info('Sent hourly job posts', { total, drafts: drafts.map((d) => `${d.kind}:${d.label}`), slot: until.toISOString() })
    return { sent: true, total, drafts: drafts.length }
  },
})
