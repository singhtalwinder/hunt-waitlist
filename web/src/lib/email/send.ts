import { Resend } from 'resend'
import { withEmailTracking } from '@/lib/digest/email-track'
import { unsubscribeUrl as signedUnsubscribeUrl } from '@/lib/digest/unsubscribe'
import { asAttachment, huntMarkImage } from '@/lib/email/inline'
import { ensureUnsubscribe, HUNT_MARK_CID, unsubscribeHeaders } from '@/lib/email/layout'

let client: Resend | null = null

export function emailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY
}

export interface EmailMessage {
  to: string | string[]
  subject: string
  html: string
  text: string
  /** Same key → Resend sends at most once, so task retries can't double-send. */
  idempotencyKey?: string
  headers?: Record<string, string>
  /** Overrides `EMAIL_FROM` for this send (e.g. a founder letter). */
  from?: string
  /** Overrides `EMAIL_REPLY_TO` for this send. */
  replyTo?: string
  /** Signed unsubscribe URL. Sets List-Unsubscribe so Gmail's native unsubscribe works. */
  unsubscribeUrl?: string
  /** When set, HTML gets an open pixel and links are rewritten through the click endpoint. */
  track?: { candidateId: string; kind: string }
  /** Inline images referenced from the HTML as `cid:<contentId>`. */
  attachments?: { filename: string; content: Buffer; contentType?: string; contentId?: string }[]
}

export type SendResult = { sent: true; id: string } | { sent: false; reason: string }

export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!process.env.RESEND_API_KEY) return { sent: false, reason: 'RESEND_API_KEY not set' }
  client ??= new Resend(process.env.RESEND_API_KEY)
  const candidateId = message.track?.candidateId
  const unsubscribeUrl =
    message.unsubscribeUrl ?? (candidateId && /^[0-9a-f-]{36}$/i.test(candidateId) ? signedUnsubscribeUrl(candidateId) : undefined)
  const ensured = unsubscribeUrl ? ensureUnsubscribe(message.html, message.text, unsubscribeUrl) : { html: message.html, text: message.text }
  const html = message.track ? withEmailTracking(ensured.html, message.track.candidateId, message.track.kind) : ensured.html
  const headers = {
    ...(unsubscribeUrl ? unsubscribeHeaders(unsubscribeUrl) : {}),
    ...message.headers,
  }
  const attachments = await withHuntMark(html, message.attachments)
  const { data, error } = await client.emails.send(
    {
      from: message.from ?? process.env.EMAIL_FROM ?? 'Hunt <hello@hunt.careers>',
      replyTo: message.replyTo ?? process.env.EMAIL_REPLY_TO ?? 'support@hunt.careers',
      to: message.to,
      subject: message.subject,
      html,
      text: ensured.text,
      headers: Object.keys(headers).length ? headers : undefined,
      attachments: attachments.length ? attachments : undefined,
    },
    message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : undefined,
  )
  if (error || !data) return { sent: false, reason: error?.message ?? 'Unknown Resend error' }
  return { sent: true, id: data.id }
}

/** Packs the wordmark into the message when the HTML asks for `cid:hunt-mark` and the caller didn't already attach it. */
async function withHuntMark(
  html: string,
  attachments?: EmailMessage['attachments'],
): Promise<NonNullable<EmailMessage['attachments']>> {
  const list = attachments ?? []
  if (!html.includes(`cid:${HUNT_MARK_CID}`) || list.some((a) => a.contentId === HUNT_MARK_CID)) return list
  try {
    return [...list, asAttachment(await huntMarkImage())]
  } catch (error) {
    console.error('Hunt mark could not be attached to email', error)
    return list
  }
}
