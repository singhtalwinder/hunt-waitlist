/**
 * Writes the founder match-feedback email to an HTML file you can open.
 *   npm run email:feedback -- [out-dir]
 *   npm run email:feedback -- --send you@example.com
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { renderMatchFeedback } from '../src/lib/digest/match-feedback'
import { sendEmail } from '../src/lib/email/send'

const sendAt = process.argv.indexOf('--send')
const to = sendAt >= 0 ? process.argv[sendAt + 1] : null
const out = process.argv.filter((a, i) => i >= 2 && a !== '--send' && i !== sendAt + 1)[0] || '/tmp/hunt-match-feedback'
mkdirSync(out, { recursive: true })

const email = renderMatchFeedback({
  name: 'Priya Nair',
  unsubscribe: 'https://hunt.careers/api/unsubscribe?c=preview&t=preview',
})
const file = `${out}/match-feedback.html`
writeFileSync(file, email.html)
console.log(`${email.subject}\n  ${file}`)
if (to) {
  const r = await sendEmail({
    to,
    subject: `[Draft] ${email.subject}`,
    html: email.html,
    text: email.text,
    from: process.env.EMAIL_FEEDBACK_FROM ?? 'Tal from Hunt <hello@hunt.careers>',
    replyTo: process.env.EMAIL_FEEDBACK_REPLY_TO ?? process.env.EMAIL_REPLY_TO ?? 'support@hunt.careers',
    track: { candidateId: 'ops', kind: 'match_feedback' },
  })
  console.log(r.sent ? `  sent to ${to} (${r.id})` : `  FAILED: ${r.reason}`)
}
