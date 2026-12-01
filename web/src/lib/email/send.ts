import { Resend } from 'resend'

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
  /** Inline images referenced from the HTML as `cid:<contentId>`. */
  attachments?: { filename: string; content: Buffer; contentType?: string; contentId?: string }[]
}

export type SendResult = { sent: true; id: string } | { sent: false; reason: string }

export async function sendEmail(message: EmailMessage): Promise<SendResult> {
  if (!process.env.RESEND_API_KEY) return { sent: false, reason: 'RESEND_API_KEY not set' }
  client ??= new Resend(process.env.RESEND_API_KEY)
  const { data, error } = await client.emails.send(
    {
      from: process.env.EMAIL_FROM ?? 'Hunt <hello@hunt.careers>',
      replyTo: process.env.EMAIL_REPLY_TO ?? 'support@hunt.careers',
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      headers: message.headers,
      attachments: message.attachments,
    },
    message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : undefined,
  )
  if (error || !data) return { sent: false, reason: error?.message ?? 'Unknown Resend error' }
  return { sent: true, id: data.id }
}
