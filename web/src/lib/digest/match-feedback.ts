import { candidateFooter, escapeHtml, FONT_BODY, gray, brandEmailLayout } from '@/lib/email/layout'
import { siteUrl } from '@/lib/env'

/** Wait this long after they have seen real job cards before asking for feedback. */
export const MATCH_FEEDBACK_DELAY = '5m' as const
export const MATCH_FEEDBACK_DELAY_MS = 5 * 60_000

export function firstName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0]
  return first || null
}

export interface FeedbackCandidate {
  matchesSeenAt: string | null
  feedbackAskedAt: string | null
}

/** True once they have seen real matches for five minutes and we have not already asked. */
export function dueForFeedback(c: FeedbackCandidate, now: Date = new Date()): boolean {
  if (c.feedbackAskedAt || !c.matchesSeenAt) return false
  const seen = Date.parse(c.matchesSeenAt)
  return Number.isFinite(seen) && now.getTime() - seen >= MATCH_FEEDBACK_DELAY_MS
}

const QUESTIONS = [
  "How do the jobs we've matched you with feel? Are they relevant to what you're looking for, or are they missing the mark?",
  "What made you decide to try Hunt? Was there something you weren't getting from other platforms?",
  'If you could change or add one thing, what would it be?',
] as const

export function renderMatchFeedback(input: { name: string | null; unsubscribe: string }): {
  subject: string
  html: string
  text: string
} {
  const first = firstName(input.name)
  const hi = first ? `Hi ${first},` : 'Hi,'
  const p = `margin:14px 0 0;font-size:16px;line-height:1.6;color:${gray[600]};font-family:${FONT_BODY}`
  const questions = QUESTIONS.map((q, i) => `<p style="${p}">${i + 1}. ${q}</p>`).join('\n')
  const body = `<p style="margin:0;font-size:16px;line-height:1.6;color:${gray[600]};font-family:${FONT_BODY}">${escapeHtml(hi)}</p>
<p style="${p}">I'm Tal, the founder of Hunt. I wanted to personally thank you for giving Hunt a try. I know there are plenty of options out there for your job search, so it really means a lot that you chose us.</p>
<p style="${p}">Since you're one of our early users, your perspective matters a lot to me, and I'd love to hear how things are going so far:</p>
${questions}
<p style="${p}">Short or long, rough or polished, any thoughts are welcome. This isn't an automated email. Every reply comes straight to my inbox and I read each one myself.</p>
<p style="${p}">Wishing you the best with your search, and thank you again for being part of this.</p>
<p style="${p}">Tal<br>Founder, Hunt</p>`
  const footer = candidateFooter(input.unsubscribe, 'You get this because you signed up to Hunt.')
  const text = [
    hi,
    '',
    "I'm Tal, the founder of Hunt. I wanted to personally thank you for giving Hunt a try. I know there are plenty of options out there for your job search, so it really means a lot that you chose us.",
    '',
    "Since you're one of our early users, your perspective matters a lot to me, and I'd love to hear how things are going so far:",
    '',
    ...QUESTIONS.map((q, i) => `${i + 1}. ${q}`),
    '',
    "Short or long, rough or polished, any thoughts are welcome. This isn't an automated email. Every reply comes straight to my inbox and I read each one myself.",
    '',
    'Wishing you the best with your search, and thank you again for being part of this.',
    '',
    'Tal',
    'Founder, Hunt',
    '',
    `Unsubscribe: ${input.unsubscribe}`,
  ].join('\n')
  return {
    subject: 'How do the matches feel?',
    text,
    html: brandEmailLayout({
      preheader: "I'd love to hear how the jobs we matched you with feel.",
      body,
      footer,
      logoSrc: `${siteUrl()}/email/hunt-mark.png`,
    }),
  }
}
