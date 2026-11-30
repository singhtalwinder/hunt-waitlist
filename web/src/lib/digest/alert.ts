import { FREE_MATCH_LIMIT, hasFullAccess } from '@/lib/billing/stripe'
import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { button, emailLayout, escapeHtml } from '@/lib/email/layout'
import { sendEmail } from '@/lib/email/send'
import { siteUrl } from '@/lib/env'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import type { DigestItem } from './digest'
import { unsubscribeUrl } from './unsubscribe'

const MAX_ITEMS = 5

export function renderMatchAlert(input: { name: string | null; items: DigestItem[]; lockedCount: number; unsubscribe: string }) {
  const first = input.name?.split(' ')[0]
  const hi = first ? `Hi ${escapeHtml(first)},` : 'Hi,'
  const total = input.items.length + input.lockedCount
  const appUrl = `${siteUrl()}/app/matches`
  const subject = `${total === 1 ? 'A new role fits' : `${total} new roles fit`} your preferences${input.items[0] ? `, including ${input.items[0].company}` : ''}`
  const footer = `You asked us to tell you when new roles matched. This is a one-time email, so we won't send another unless you ask again. <a href="${input.unsubscribe}" style="color:#78716c">Unsubscribe</a>`

  const cards = input.items
    .map(
      (i) => `<div style="padding:16px 0;border-top:1px solid #f0efed;">
  <div style="font-size:12px;font-weight:600;color:${i.verdict === 'strong' ? '#15803d' : '#b45309'};text-transform:uppercase;letter-spacing:.04em">${i.verdict === 'strong' ? 'Strong fit' : 'Stretch'}</div>
  <a href="${escapeHtml(i.url)}" style="display:block;margin-top:4px;font-size:16px;font-weight:600;color:#111;text-decoration:none">${escapeHtml(i.title)}</a>
  <div style="font-size:13px;color:#78716c;margin-top:2px">${escapeHtml(i.company)}${i.location ? ` · ${escapeHtml(i.location)}` : ''}</div>
  <p style="margin:8px 0 0;font-size:14px;line-height:1.55;color:#44403c">${escapeHtml(i.why)}</p>
</div>`,
    )
    .join('')
  const locked = input.lockedCount
    ? `<p style="margin:16px 0 0;padding:14px;border-radius:10px;background:#fff7ed;font-size:14px;color:#9a3412">+${input.lockedCount} more ${input.lockedCount === 1 ? 'match' : 'matches'}. <a href="${siteUrl()}/app/settings" style="color:#9a3412;font-weight:600">Upgrade to see them all</a>.</p>`
    : ''
  const body = `<p style="margin:0 0 6px;font-size:15px;line-height:1.6">${hi}</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.6">You asked us to let you know when there were roles that fit your preferences. There are now:</p>
${cards}${locked}
<div style="margin-top:22px">${button(appUrl, 'See your matches')}</div>`
  const text = [
    first ? `Hi ${first},` : 'Hi,',
    '',
    'You asked us to let you know when there were roles that fit your preferences. There are now:',
    '',
    ...input.items.map((i) => `${i.verdict === 'strong' ? '[Strong fit]' : '[Stretch]'} ${i.title} at ${i.company}\n${i.why}\n${i.url}\n`),
    input.lockedCount ? `+${input.lockedCount} more: ${siteUrl()}/app/settings\n` : '',
    `All matches: ${appUrl}`,
    `Unsubscribe: ${input.unsubscribe}`,
  ].join('\n')
  return { subject, text, html: emailLayout({ preheader: input.items.map((i) => `${i.title} at ${i.company}`).slice(0, 3).join(' · '), body, footer }) }
}

export type AlertResult = { status: 'sent' | 'none' | 'skipped' | 'failed'; reason?: string; items?: number }

/**
 * For someone who asked to be told when new roles match: if there are matches they can see and haven't looked at,
 * email them once and switch the request off. Silent otherwise, so they only ever hear from us with something to show.
 */
export async function sendMatchAlert(db: ServiceClient, candidateId: string, dayKey: string): Promise<AlertResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, full_name, notify_when_matches, onboarding_completed_at, parsed_profile, preferences')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  if (!c.notify_when_matches || !c.onboarding_completed_at) return { status: 'skipped', reason: 'no alert requested' }
  const { data: profile } = await db.from('profiles').select('email').eq('id', c.user_id).single()
  if (!profile?.email) return { status: 'skipped', reason: 'no email' }

  const prefs = readPreferences(c.preferences, readProfile(c.parsed_profile))
  // Matches they have already looked at don't count: they know about those.
  const { data: rows, error: mError } = await db
    .from('matches')
    .select('id, verdict, score, explanation, jobs!inner(title, url, apply_url, location_raw, status, companies(name))')
    .eq('candidate_id', candidateId)
    .eq('state', 'new')
    .is('shown_at', null)
    .in('verdict', visibleVerdicts(prefs.strictness))
    .eq('jobs.status', 'active')
    .order('score', { ascending: false })
    .limit(40)
  if (mError) throw mError
  if (!rows?.length) return { status: 'none' }

  const full = await hasFullAccess(db, c.user_id)
  const limit = full ? MAX_ITEMS : Math.min(MAX_ITEMS, FREE_MATCH_LIMIT)
  const items: DigestItem[] = rows.slice(0, limit).map((m) => ({
    matchId: m.id,
    title: m.jobs.title,
    company: m.jobs.companies?.name ?? '',
    location: m.jobs.location_raw,
    verdict: m.verdict,
    why: ((m.explanation ?? {}) as Partial<Explanation>).why ?? '',
    url: m.jobs.apply_url ?? m.jobs.url,
  }))
  // Only free accounts have matches held back behind an upgrade; for everyone else the button shows the rest.
  const lockedCount = full ? 0 : Math.max(0, rows.length - items.length)

  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderMatchAlert({ name: c.full_name, items, lockedCount, unsubscribe })
  const result = await sendEmail({
    to: profile.email,
    ...email,
    idempotencyKey: `match-alert:${candidateId}:${dayKey}`,
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  })
  if (!result.sent) return { status: 'failed', reason: result.reason }

  // Switch it off only once the email is out, so a failed send tries again tomorrow. Recording the jobs keeps Monday's digest from repeating them.
  await db.from('candidates').update({ notify_when_matches: false }).eq('id', candidateId)
  await db.from('digests').insert({ candidate_id: candidateId, match_ids: items.map((i) => i.matchId), email_id: result.id, status: 'sent' })
  return { status: 'sent', items: items.length }
}
