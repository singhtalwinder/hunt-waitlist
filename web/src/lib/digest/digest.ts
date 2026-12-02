import { track } from '@/lib/analytics/track'
import { FREE_MATCH_LIMIT, hasFullAccess } from '@/lib/billing/stripe'
import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { button, emailLayout, escapeHtml } from '@/lib/email/layout'
import { sendEmail } from '@/lib/email/send'
import { siteUrl } from '@/lib/env'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import { unsubscribeUrl } from './unsubscribe'

const MAX_ITEMS = 8

export interface DigestItem {
  matchId: string
  title: string
  company: string
  location: string | null
  verdict: string
  why: string
  url: string
}

export function renderDigest(input: { name: string | null; items: DigestItem[]; lockedCount: number; unsubscribe: string }) {
  const first = input.name?.split(' ')[0]
  const hi = first ? `Hi ${escapeHtml(first)},` : 'Hi,'
  const appUrl = `${siteUrl()}/app/matches`
  const footer = `You get this because you signed up to Hunt. <a href="${siteUrl()}/app/settings" style="color:#78716c">Email settings</a> · <a href="${input.unsubscribe}" style="color:#78716c">Unsubscribe</a>`

  if (!input.items.length) {
    const subject = 'No strong fits this week'
    const text = `${first ? `Hi ${first},` : 'Hi,'}\n\nWe checked every new role this week and nothing was a strong fit for you, so we're not going to pad this email. We'll keep looking.\n\nIf your search has changed, update your preferences: ${siteUrl()}/app/profile\n\nUnsubscribe: ${input.unsubscribe}`
    const body = `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${hi}</p>
<p style="margin:0 0 14px;font-size:15px;line-height:1.6">We checked every new role this week and <strong>nothing was a strong fit</strong> for you, so we're not going to pad this email with jobs you wouldn't get. We'll keep looking.</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#57534e">If what you're looking for has changed, updating your preferences helps.</p>
${button(`${siteUrl()}/app/profile`, 'Update preferences')}`
    return { subject, text, html: emailLayout({ preheader: "Nothing worth your time this week. We'll keep looking.", body, footer }) }
  }

  const strong = input.items.filter((i) => i.verdict === 'strong').length
  const subject = strong
    ? `${strong} strong ${strong === 1 ? 'fit' : 'fits'} this week${input.items[0] ? `, including ${input.items[0].company}` : ''}`
    : `${input.items.length} roles worth a look this week`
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
    ? `<p style="margin:16px 0 0;padding:14px;border-radius:10px;background:#fff7ed;font-size:14px;color:#9a3412">+${input.lockedCount} more ${input.lockedCount === 1 ? 'match' : 'matches'} this week. <a href="${siteUrl()}/app/settings" style="color:#9a3412;font-weight:600">Upgrade to see them all</a>.</p>`
    : ''
  const body = `<p style="margin:0 0 6px;font-size:15px;line-height:1.6">${hi}</p>
<p style="margin:0 0 8px;font-size:15px;line-height:1.6">Here are this week's roles we think you'd genuinely get, best first.</p>
${cards}${locked}
<div style="margin-top:22px">${button(appUrl, 'See all your matches')}</div>`
  const text = [
    first ? `Hi ${first},` : 'Hi,',
    '',
    "This week's roles we think you'd genuinely get:",
    '',
    ...input.items.map((i) => `${i.verdict === 'strong' ? '[Strong fit]' : '[Stretch]'} ${i.title} at ${i.company}\n${i.why}\n${i.url}\n`),
    input.lockedCount ? `+${input.lockedCount} more: ${siteUrl()}/app/settings\n` : '',
    `All matches: ${appUrl}`,
    `Unsubscribe: ${input.unsubscribe}`,
  ].join('\n')
  return { subject, text, html: emailLayout({ preheader: input.items.map((i) => `${i.title} at ${i.company}`).slice(0, 3).join(' · '), body, footer }) }
}

export type DigestResult = { status: 'sent' | 'empty' | 'skipped' | 'failed'; reason?: string; items?: number }

/**
 * Sends one candidate their weekly email. Only matches never emailed before are included, so a
 * retry or a second run in the same week can't repeat jobs, and the Resend key stops double sends.
 */
export async function sendDigest(db: ServiceClient, candidateId: string, weekKey: string): Promise<DigestResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, full_name, email_frequency, onboarding_completed_at, parsed_profile, preferences')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  if (c.email_frequency !== 'weekly' || !c.onboarding_completed_at) return { status: 'skipped', reason: 'email off or not onboarded' }
  const { data: profile } = await db.from('profiles').select('email').eq('id', c.user_id).single()
  if (!profile?.email) return { status: 'skipped', reason: 'no email' }

  const prefs = readPreferences(c.preferences, readProfile(c.parsed_profile))
  const { data: past } = await db.from('digests').select('match_ids').eq('candidate_id', candidateId).order('sent_at', { ascending: false }).limit(12)
  const alreadySent = new Set((past ?? []).flatMap((d) => d.match_ids))

  const { data: rows, error: mError } = await db
    .from('matches')
    .select('id, verdict, score, explanation, jobs!inner(title, url, apply_url, location_raw, status, companies(name))')
    .eq('candidate_id', candidateId)
    .eq('state', 'new')
    .in('verdict', visibleVerdicts(prefs.strictness))
    .eq('jobs.status', 'active')
    .gte('created_at', new Date(Date.now() - 14 * 864e5).toISOString())
    .order('score', { ascending: false })
    .limit(40)
  if (mError) throw mError

  const fresh = (rows ?? []).filter((m) => !alreadySent.has(m.id))
  const full = await hasFullAccess(db, c.user_id)
  const limit = full ? MAX_ITEMS : FREE_MATCH_LIMIT
  const items: DigestItem[] = fresh.slice(0, limit).map((m) => ({
    matchId: m.id,
    title: m.jobs.title,
    company: m.jobs.companies?.name ?? '',
    location: m.jobs.location_raw,
    verdict: m.verdict,
    why: ((m.explanation ?? {}) as Partial<Explanation>).why ?? '',
    url: m.jobs.apply_url ?? m.jobs.url,
  }))
  const lockedCount = full ? 0 : Math.max(0, Math.min(fresh.length, MAX_ITEMS) - items.length)

  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderDigest({ name: c.full_name, items, lockedCount, unsubscribe })
  const result = await sendEmail({
    to: profile.email,
    ...email,
    idempotencyKey: `digest:${candidateId}:${weekKey}`,
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  })
  const status = !result.sent ? 'failed' : items.length ? 'sent' : 'empty'
  await db.from('digests').insert({
    candidate_id: candidateId,
    match_ids: items.map((i) => i.matchId),
    email_id: result.sent ? result.id : null,
    status,
    error: result.sent ? null : result.reason,
  })
  if (result.sent) {
    await db.from('candidates').update({ last_digest_at: new Date().toISOString() }).eq('id', candidateId)
    await track(db, { name: 'email_sent', userId: c.user_id, properties: { kind: 'digest', items: items.length, status } })
  }
  return { status, items: items.length, reason: result.sent ? undefined : result.reason }
}

/** ISO year-week, e.g. "2026-W48": the idempotency unit for weekly emails. */
export function isoWeek(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 864e5 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}
