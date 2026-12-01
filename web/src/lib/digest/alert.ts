import { readPreferences, readProfile } from '@/lib/candidate/profile'
import { sendEmail } from '@/lib/email/send'
import { visibleVerdicts, type Explanation } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import { renderMatchTeaser, type TeaserItem } from './teaser'
import { unsubscribeUrl } from './unsubscribe'

const TOP = 3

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
    companies: { name: string; domain: string | null; industry: string | null } | null
  }
}

export function alertFooter(unsubscribe: string): string {
  return `You asked us to tell you when new roles matched. This is a one-time email, so we won't send another unless you ask again. <a href="${unsubscribe}" style="color:#6b7280">Unsubscribe</a>`
}

export type AlertResult = { status: 'sent' | 'none' | 'skipped' | 'failed'; reason?: string; items?: number }

type Built = { status: 'ready'; to: string; subject: string; html: string; text: string; headers: Record<string, string>; total: number } | { status: 'none' | 'skipped'; reason?: string }

/**
 * The alert for one candidate, built but not sent, and with nothing changed in the database. Null-ish statuses mean there
 * is nothing to send: no alert requested, no email address, or no unseen matches. The email is a teaser: a count and
 * clues to the top three, never the company or the title (see `renderMatchTeaser`).
 */
export async function buildMatchAlert(db: ServiceClient, candidateId: string, opts: { force?: boolean } = {}): Promise<Built> {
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
  const { data, count, error: mError } = await db
    .from('matches')
    .select(
      'id, verdict, score, explanation, jobs!inner(title, location_raw, status, seniority, role_family, workplace, salary_min, salary_max, salary_currency, posted_at, first_seen_at, company_id, companies(name, domain, industry))',
      { count: 'exact' },
    )
    .eq('candidate_id', candidateId)
    .eq('state', 'new')
    .is('shown_at', null)
    .in('verdict', visibleVerdicts(prefs.strictness))
    .eq('jobs.status', 'active')
    .order('score', { ascending: false })
    .limit(40)
  if (mError) throw mError
  const rows = (data ?? []) as unknown as AlertRow[]
  if (!rows.length) return { status: 'none' }

  const items: TeaserItem[] = rows.slice(0, TOP).map((m) => {
    const j = m.jobs
    const x = m.explanation ?? {}
    return {
      companyId: j.company_id,
      company: j.companies?.name ?? '',
      domain: j.companies?.domain ?? null,
      title: j.title,
      score: m.score,
      verdict: m.verdict,
      seniority: j.seniority,
      family: j.role_family,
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
  const total = count ?? rows.length
  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderMatchTeaser({ name: c.full_name, items, total, strong: rows.filter((m) => m.verdict === 'strong').length, footer: alertFooter(unsubscribe) })
  return {
    status: 'ready',
    to: profile.email,
    ...email,
    total,
    headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

/**
 * For someone who asked to be told when new roles match: if there are matches they haven't looked at, email them once
 * and switch the request off. Silent otherwise, so they only ever hear from us with something to show.
 */
export async function sendMatchAlert(db: ServiceClient, candidateId: string, dayKey: string): Promise<AlertResult> {
  const built = await buildMatchAlert(db, candidateId)
  if (built.status !== 'ready') return built
  const { to, subject, html, text, headers, total } = built
  const result = await sendEmail({ to, subject, html, text, idempotencyKey: `match-alert:${candidateId}:${dayKey}`, headers })
  if (!result.sent) return { status: 'failed', reason: result.reason }

  // Switch it off only once the email is out, so a failed send tries again tomorrow. The teaser doesn't name any role, so
  // no matches are recorded as sent: Monday's digest is still where they get listed in full.
  await db.from('candidates').update({ notify_when_matches: false }).eq('id', candidateId)
  await db.from('digests').insert({ candidate_id: candidateId, match_ids: [], email_id: result.id, status: 'sent' })
  return { status: 'sent', items: total }
}
