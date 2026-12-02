/**
 * Builds the real new-matches alert for one account, without sending it or changing anything in the database.
 *   npm run alert:preview -- <email>                 write the HTML to /tmp/hunt-alert-preview.html
 *   npm run alert:preview -- <email> --send          also email a "[Test]" copy to that address
 * It works even when the account hasn't asked for alerts. The images in the email load from NEXT_PUBLIC_SITE_URL, so for a
 * test that shows them in an inbox, run it against the live site: NEXT_PUBLIC_SITE_URL=https://hunt.careers npm run ...
 */
import { writeFileSync } from 'node:fs'
import { buildMatchAlert } from '../src/lib/digest/alert'
import { sendEmail } from '../src/lib/email/send'
import { createServiceClient } from '../src/lib/supabase/service'

const email = process.argv[2]
const send = process.argv.includes('--send')
if (!email || email.startsWith('--')) throw new Error('Usage: npm run alert:preview -- <email> [--send]')

const db = createServiceClient()
const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 })
const user = users.users.find((u) => u.email?.toLowerCase() === email.toLowerCase())
if (!user) throw new Error(`No user ${email}`)
const { data: c } = await db.from('candidates').select('id').eq('user_id', user.id).not('onboarding_completed_at', 'is', null).maybeSingle()
if (!c) throw new Error(`${email} has no onboarded candidate profile`)

const built = await buildMatchAlert(db, c.id, { force: true })
if (built.status !== 'ready') {
  console.log(`Nothing to send: ${built.status}${built.reason ? ` (${built.reason})` : ''}`)
  process.exit(0)
}
writeFileSync('/tmp/hunt-alert-preview.html', built.html)
console.log(`Subject: ${built.subject}\n${built.total} matches. HTML written to /tmp/hunt-alert-preview.html`)

if (send) {
  const r = await sendEmail({
    to: built.to,
    subject: `[Test] ${built.subject}`,
    html: built.html,
    text: built.text,
    unsubscribeUrl: built.unsubscribeUrl,
    track: { candidateId: c.id, kind: 'alert' },
  })
  console.log(r.sent ? `Sent to ${built.to} (${r.id})` : `FAILED: ${r.reason}`)
}
