import { tasks } from '@trigger.dev/sdk'
import { track } from '@/lib/analytics/track'
import { selectAll } from '@/lib/db/paginate'
import { sendEmail } from '@/lib/email/send'
import type { ServiceClient } from '@/lib/supabase/service'
import type { sendMatchFeedbackTask } from '@/trigger/match-feedback'
import { dueForFeedback, MATCH_FEEDBACK_DELAY, MATCH_FEEDBACK_DELAY_MS, renderMatchFeedback } from './match-feedback'
import { unsubscribeUrl } from './unsubscribe'

const FEEDBACK_FROM = () => process.env.EMAIL_FEEDBACK_FROM || 'Tal from Hunt <hello@hunt.careers>'
const FEEDBACK_REPLY_TO = () => process.env.EMAIL_FEEDBACK_REPLY_TO || process.env.EMAIL_REPLY_TO || 'support@hunt.careers'

export const MATCH_FEEDBACK_IDEMPOTENCY = (candidateId: string) => `match-feedback:${candidateId}`

interface DueRow {
  id: string
  user_id: string
  email_frequency: string
  matches_seen_at: string | null
  feedback_asked_at: string | null
}

/**
 * Remember the first time this person actually saw job cards, then queue the founder check-in for five minutes later.
 * Later visits do not move the clock or enqueue again. Without Trigger.dev there is no worker to wait; the five-minute
 * cron is the backstop.
 */
export async function onActualMatchesShown(db: ServiceClient, candidateId: string, now: Date = new Date()): Promise<void> {
  const { data } = await db.from('candidates').select('matches_seen_at, feedback_asked_at').eq('id', candidateId).single()
  if (data?.feedback_asked_at) return
  const firstLook = !data?.matches_seen_at
  if (firstLook) {
    await db.from('candidates').update({ matches_seen_at: now.toISOString() }).eq('id', candidateId).is('matches_seen_at', null)
  }
  if (!firstLook || !process.env.TRIGGER_SECRET_KEY) return
  await tasks.trigger<typeof sendMatchFeedbackTask>(
    'send-match-feedback',
    { candidateId },
    { delay: MATCH_FEEDBACK_DELAY, idempotencyKey: MATCH_FEEDBACK_IDEMPOTENCY(candidateId), idempotencyKeyTTL: '30d' },
  )
}

/**
 * People who saw real matches at least five minutes ago and have not been asked yet. Unsubscribed and internal
 * accounts are left out; the send itself checks again so a race cannot email them.
 */
export async function dueMatchFeedback(db: ServiceClient, now: Date = new Date()): Promise<string[]> {
  const cutoff = new Date(now.getTime() - MATCH_FEEDBACK_DELAY_MS).toISOString()
  const rows = await selectAll<DueRow>(
    (from, to) =>
      db
        .from('candidates')
        .select('id, user_id, email_frequency, matches_seen_at, feedback_asked_at')
        .is('feedback_asked_at', null)
        .not('matches_seen_at', 'is', null)
        .lte('matches_seen_at', cutoff)
        .neq('email_frequency', 'off')
        .not('onboarding_completed_at', 'is', null)
        .order('id')
        .range(from, to),
    100_000,
  )
  if (!rows.length) return []

  const userIds = [...new Set(rows.map((r) => r.user_id))]
  const profiles = new Map<string, { email: string; exclude: boolean }>()
  for (let i = 0; i < userIds.length; i += 1000) {
    const { data, error } = await db.from('profiles').select('id, email, exclude_from_tracking').in('id', userIds.slice(i, i + 1000))
    if (error) throw error
    for (const p of data ?? []) profiles.set(p.id, { email: p.email, exclude: p.exclude_from_tracking })
  }

  const due: string[] = []
  for (const r of rows) {
    const profile = profiles.get(r.user_id)
    if (!profile?.email || profile.exclude) continue
    if (!dueForFeedback({ matchesSeenAt: r.matches_seen_at, feedbackAskedAt: r.feedback_asked_at }, now)) continue
    due.push(r.id)
  }
  return due
}

export type FeedbackSendResult = { status: 'sent' | 'skipped' | 'failed'; reason?: string }

/**
 * Sends the founder check-in if they have seen real matches for five minutes, have not already been asked, and have
 * not unsubscribed. Marks the send only after Resend accepts it.
 */
export async function sendMatchFeedback(db: ServiceClient, candidateId: string, now: Date = new Date()): Promise<FeedbackSendResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, full_name, email_frequency, onboarding_completed_at, matches_seen_at, feedback_asked_at')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  if (c.feedback_asked_at) return { status: 'skipped', reason: 'already sent' }
  if (!c.onboarding_completed_at) return { status: 'skipped', reason: 'not onboarded' }
  if (c.email_frequency === 'off') return { status: 'skipped', reason: 'unsubscribed' }
  if (!c.matches_seen_at) return { status: 'skipped', reason: 'not seen' }
  if (!dueForFeedback({ matchesSeenAt: c.matches_seen_at, feedbackAskedAt: c.feedback_asked_at }, now)) {
    return { status: 'skipped', reason: 'too soon' }
  }

  const { data: profile } = await db.from('profiles').select('email, exclude_from_tracking').eq('id', c.user_id).maybeSingle()
  if (profile?.exclude_from_tracking) return { status: 'skipped', reason: 'internal' }
  if (!profile?.email) return { status: 'skipped', reason: 'no email' }

  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderMatchFeedback({ name: c.full_name, unsubscribe })
  const result = await sendEmail({
    to: profile.email,
    ...email,
    from: FEEDBACK_FROM(),
    replyTo: FEEDBACK_REPLY_TO(),
    idempotencyKey: MATCH_FEEDBACK_IDEMPOTENCY(candidateId),
    unsubscribeUrl: unsubscribe,
    track: { candidateId, kind: 'match_feedback' },
  })
  if (!result.sent) return { status: 'failed', reason: result.reason }

  await db.from('candidates').update({ feedback_asked_at: now.toISOString() }).eq('id', candidateId)
  await track(db, { name: 'email_sent', userId: c.user_id, properties: { kind: 'match_feedback' } })
  return { status: 'sent' }
}
