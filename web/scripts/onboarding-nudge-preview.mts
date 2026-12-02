/**
 * Writes the four onboarding drop-off emails to HTML files you can open.
 *   npm run email:onboarding -- [out-dir]
 *   npm run email:onboarding -- --send you@example.com
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { NUDGE_STAGES, renderOnboardingNudge } from '../src/lib/digest/onboarding-nudge'
import { sendEmail } from '../src/lib/email/send'

const sendAt = process.argv.indexOf('--send')
const to = sendAt >= 0 ? process.argv[sendAt + 1] : null
const out = process.argv.filter((a, i) => i >= 2 && a !== '--send' && i !== sendAt + 1)[0] || '/tmp/hunt-onboarding-nudges'
mkdirSync(out, { recursive: true })

let n = 0
for (const stage of NUDGE_STAGES) {
  const email = renderOnboardingNudge({
    stage,
    name: 'Priya Nair',
    unsubscribe: 'https://hunt.careers/api/unsubscribe?c=preview&t=preview',
  })
  const file = `${out}/${stage}.html`
  writeFileSync(file, email.html)
  console.log(`${stage}\n  ${email.subject}\n  ${file}`)
  if (to) {
    const r = await sendEmail({
      to,
      subject: `[Draft ${++n}/${NUDGE_STAGES.length}] ${email.subject}`,
      html: email.html,
      text: email.text,
      track: { candidateId: 'ops', kind: 'onboarding_nudge' },
    })
    console.log(r.sent ? `  sent to ${to} (${r.id})` : `  FAILED: ${r.reason}`)
  }
  console.log()
}
