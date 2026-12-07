import { track } from '@/lib/analytics/track'
import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { asAttachment, washImages } from '@/lib/email/inline'
import { candidateFooter } from '@/lib/email/layout'
import { sendEmail, type EmailMessage } from '@/lib/email/send'
import { cachedTitleProfiles } from '@/lib/engine/titles/label'
import { familyFromProfile, titleKey } from '@/lib/engine/title-profile'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import { pickCards, renderMatchTeaser, type TeaserItem } from './teaser'
import { unsubscribeUrl } from './unsubscribe'

/** How many of the best matches are looked at when choosing the three cards. */
const CONSIDER = 12

/**
 * The shape of the match query below, typed here and not taken from the generated database types: `companies.industry`
 * is newer than them, and this keeps the alert compiling whichever version of those types is checked in.
 */
interface AlertRow {
  id: string
  verdict: string
  score: number
  explanation: Partial<Explanation> | null
  jobs: {
    title: string
    location_raw: string | null
    seniority: string | null
    role_family: string | null
    workplace: string | null
    salary_min: number | null
    salary_max: number | null
    salary_currency: string | null
    posted_at: string | null
    first_seen_at: string
    company_id: string
    companies: { name: string; domain: string | null; website: string | null; logo_url: string | null; industry: string | null } | null
  }
}

export function alertFooter(unsubscribe: string): string {
  return candidateFooter(
    unsubscribe,
    'You asked us to tell you when new roles matched. We only email when there is something new, at most twice a day, at 9am and 6pm your time.',
  )
}

/**
 * `candidates.last_alert_at` is newer than the generated database types, so it is read and written through these two
 * helpers with the casts kept in one place.
 */
async function lastAlertAt(db: ServiceClient, candidateId: string): Promise<string | null> {
  const { data } = await db.from('candidates').select('last_alert_at' as '*').eq('id', candidateId).single()
  return (data as unknown as { last_alert_at: string | null } | null)?.last_alert_at ?? null
}

async function markAlerted(db: ServiceClient, candidateId: string, at: Date): Promise<void> {
  await db.from('candidates').update({ last_alert_at: at.toISOString() } as never).eq('id', candidateId)
}

export type AlertResult = { status: 'sent' | 'none' | 'skipped' | 'failed'; reason?: string; items?: number }

type Built =
  | {
      status: 'ready'
      to: string
      subject: string
      html: string
      text: string
      unsubscribeUrl: string
      total: number
      userId: string
      attachments: NonNullable<EmailMessage['attachments']>
    }
  | { status: 'none' | 'skipped'; reason?: string }

/**
 * The alert for one candidate, built but not sent, and with nothing changed in the database. Null-ish statuses mean there
 * is nothing to send: no alert requested, no email address, or no unseen matches. The email is a teaser: a count and
 * clues to the top three, never the company or the title (see `renderMatchTeaser`).
 */
export async function buildMatchAlert(db: ServiceClient, candidateId: string, opts: { force?: boolean } = {}): Promise<Built> {
  // `force` is for previews: it ignores both the opt-in and the "since the last email" cut-off.
  const since = opts.force ? null : await lastAlertAt(db, candidateId)
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, full_name, notify_when_matches, onboarding_completed_at, parsed_profile, preferences')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  if ((!c.notify_when_matches && !opts.force) || !c.onboarding_completed_at) return { status: 'skipped', reason: 'no alert requested' }
  const { data: profile } = await db.from('profiles').select('email').eq('id', c.user_id).single()
  if (!profile?.email) return { status: 'skipped', reason: 'no email' }

  const prefs = readPreferences(c.preferences, readProfile(c.parsed_profile))
  // Matches they have already looked at don't count: they know about those.
  let query = db
    .from('matches')
    .select(
      'id, verdict, score, explanation, jobs!inner(title, location_raw, status, seniority, role_family, workplace, salary_min, salary_max, salary_currency, posted_at, first_seen_at, company_id, companies(name, domain, website, logo_url, industry))',
      { count: 'exact' },
    )
    .eq('candidate_id', candidateId)
    .eq('state', 'new')
    .is('shown_at', null)
    .in('verdict', visibleVerdicts(prefs.strictness))
    .eq('jobs.status', 'active')
  // Only what is new since the last alert, so the email never repeats itself.
  if (since) query = query.gt('created_at', since)
  const { data, count, error: mError } = await query.order('score', { ascending: false }).limit(40)
  if (mError) throw mError
  const rows = (data ?? []) as unknown as AlertRow[]
  if (!rows.length) return { status: 'none' }

  // A few more than are shown, so that when the best ones read alike (the company is hidden) there are others to pick from.
  const considered = rows.slice(0, CONSIDER)
  const labelled = await cachedTitleProfiles(
    db,
    considered.map((m) => m.jobs.title),
  ).catch(() => new Map())
  const candidates: TeaserItem[] = considered.map((m) => {
    const j = m.jobs
    const x = m.explanation ?? {}
    const reading = labelled.get(titleKey(j.title))
    const storedFamily = j.role_family && j.role_family !== 'other' ? j.role_family : null
    return {
      companyId: j.company_id,
      company: j.companies?.name ?? '',
      domain: j.companies?.domain ?? null,
      logoUrl: j.companies?.logo_url ?? null,
      website: j.companies?.website ?? null,
      title: j.title,
      score: m.score,
      verdict: m.verdict,
      seniority: j.seniority ?? reading?.seniority ?? null,
      family: storedFamily ?? (reading ? familyFromProfile(reading) : null),
      industry: j.companies?.industry ?? null,
      workplace: j.workplace,
      city: j.location_raw?.split(/[,;(/-]/)[0]?.trim() || null,
      salary: { min: j.salary_min, max: j.salary_max, currency: j.salary_currency },
      why: x.why ?? '',
      strengths: x.strengths ?? [],
      likelihood: x.interviewLikelihood ?? null,
      since: new Date(j.posted_at ?? j.first_seen_at),
      sinceIsPosted: !!j.posted_at,
    }
  })
  const items = pickCards(candidates)
  const total = count ?? rows.length
  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderMatchTeaser({
    name: c.full_name,
    items,
    total,
    strong: rows.filter((m) => m.verdict === 'strong').length,
    footer: alertFooter(unsubscribe),
    unsubscribe,
  })
  const attachments = (
    await washImages(items.map((i) => ({ id: i.companyId, logo_url: i.logoUrl, domain: i.domain, website: i.website })))
  ).map(asAttachment)
  return {
    status: 'ready',
    to: profile.email,
    ...email,
    total,
    userId: c.user_id,
    unsubscribeUrl: unsubscribe,
    attachments,
  }
}

/**
 * For someone who asked to be told when new roles match: if matches have appeared since their last alert and they
 * haven't looked at them, email them and remember when. Silent otherwise, so they only hear from us with something new.
 * It stays switched on (they unsubscribe or toggle it off); `slot` is the local 9am/6pm slot, so a repeated run in the
 * same slot can't send twice.
 */
export async function sendMatchAlert(db: ServiceClient, candidateId: string, slot: string, now: Date = new Date()): Promise<AlertResult> {
  const built = await buildMatchAlert(db, candidateId)
  if (built.status !== 'ready') return built
  const { to, subject, html, text, unsubscribeUrl, total, userId, attachments } = built
  const result = await sendEmail({
    to,
    subject,
    html,
    text,
    attachments,
    idempotencyKey: `match-alert:${candidateId}:${slot}`,
    unsubscribeUrl,
    track: { candidateId, kind: 'alert' },
  })
  if (!result.sent) return { status: 'failed', reason: result.reason }

  // Only once the email is out, so a failed send retries at the next slot with the same matches. The teaser doesn't name
  // any role, so no matches are marked as sent (Monday's digest still lists them in full), and nothing is written to
  // `digests`: its recent rows decide what the weekly digest skips, and these would crowd the real ones out.
  await markAlerted(db, candidateId, now)
  await track(db, { name: 'email_sent', userId, properties: { kind: 'alert', items: total } })
  return { status: 'sent', items: total }
}
