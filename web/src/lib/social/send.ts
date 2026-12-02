import { Resend } from 'resend'
import { withEmailTracking } from '@/lib/digest/email-track'

/**
 * The hourly post drafts send with their own Resend key (`TWEET_RESEND_API_KEY`), not the shared `RESEND_API_KEY`.
 * The shared key is what switches on candidate-facing email (weekly digest, match alerts) and health alerts, so keeping
 * these separate means drafts can go to the owner without turning any of that on. Use the same key value if you like.
 */
export function postEmailConfigured(): boolean {
  return !!process.env.TWEET_RESEND_API_KEY
}

export type PostEmailResult = { sent: true; id: string } | { sent: false; reason: string }

export async function sendPostEmail(message: {
  to: string[]
  subject: string
  html: string
  text: string
  /** Same key → Resend sends at most once, so task retries cannot double-send. */
  idempotencyKey: string
}): Promise<PostEmailResult> {
  const key = process.env.TWEET_RESEND_API_KEY
  if (!key) return { sent: false, reason: 'TWEET_RESEND_API_KEY not set' }
  const { idempotencyKey, ...email } = message
  const { data, error } = await new Resend(key).emails.send(
    {
      from: process.env.EMAIL_FROM ?? 'Hunt <hello@hunt.careers>',
      ...email,
      html: withEmailTracking(email.html, 'ops', 'tweet'),
    },
    { idempotencyKey },
  )
  if (error || !data) return { sent: false, reason: error?.message ?? 'Unknown Resend error' }
  return { sent: true, id: data.id }
}
