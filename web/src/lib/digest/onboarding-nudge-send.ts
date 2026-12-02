import { track } from '@/lib/analytics/track'
import { selectAll } from '@/lib/db/paginate'
import { sendEmail } from '@/lib/email/send'
import type { ServiceClient } from '@/lib/supabase/service'
import { dueForNudge, inferredLastStep, renderOnboardingNudge, type NudgeStage } from './onboarding-nudge'
import { unsubscribeUrl } from './unsubscribe'

function stepFromEvent(properties: unknown): string | null {
  if (!properties || typeof properties !== 'object') return null
  const step = (properties as { step?: unknown }).step
  return typeof step === 'string' && step ? step : null
}

interface IncompleteRow {
  id: string
  user_id: string
  full_name: string | null
  created_at: string
  resume_path: string | null
  email_frequency: string
  onboarding_completed_at: string | null
  last_nudge_at: string | null
  last_nudge_stage: string | null
}

async function latestSteps(db: ServiceClient, userIds: string[]): Promise<Map<string, { step: string; at: string }>> {
  const latest = new Map<string, { step: string; at: string }>()
  for (let i = 0; i < userIds.length; i += 50) {
    const chunk = userIds.slice(i, i + 50)
    const { data, error } = await db
      .from('product_events')
      .select('user_id, properties, created_at')
      .eq('name', 'onboarding_step')
      .in('user_id', chunk)
      .order('created_at', { ascending: false })
      .limit(1000)
    if (error) throw error
    for (const e of data ?? []) {
      if (!e.user_id || latest.has(e.user_id)) continue
      const step = stepFromEvent(e.properties)
      if (step) latest.set(e.user_id, { step, at: e.created_at })
    }
  }
  return latest
}

/**
 * Incomplete accounts that have stalled on a stage we have not already emailed, are not unsubscribed,
 * and are not internal.
 */
export async function dueOnboardingNudges(db: ServiceClient, now: Date = new Date()): Promise<{ candidateId: string; stage: NudgeStage }[]> {
  const rows = await selectAll<IncompleteRow>(
    (from, to) =>
      db
        .from('candidates')
        .select('id, user_id, full_name, created_at, resume_path, email_frequency, onboarding_completed_at, last_nudge_at, last_nudge_stage')
        .is('onboarding_completed_at', null)
        .neq('email_frequency', 'off')
        .order('id')
        .range(from, to),
    100_000,
  )
  if (!rows.length) return []

  const userIds = rows.map((r) => r.user_id)
  const profiles = new Map<string, { email: string; exclude: boolean }>()
  for (let i = 0; i < userIds.length; i += 1000) {
    const { data, error } = await db.from('profiles').select('id, email, exclude_from_tracking').in('id', userIds.slice(i, i + 1000))
    if (error) throw error
    for (const p of data ?? []) profiles.set(p.id, { email: p.email, exclude: p.exclude_from_tracking })
  }
  const steps = await latestSteps(db, userIds)

  const due: { candidateId: string; stage: NudgeStage }[] = []
  for (const r of rows) {
    const profile = profiles.get(r.user_id)
    if (!profile?.email || profile.exclude) continue
    const ev = steps.get(r.user_id)
    const stage = dueForNudge(
      {
        createdAt: r.created_at,
        lastNudgeStage: r.last_nudge_stage,
        lastStep: inferredLastStep(ev?.step, r.resume_path),
        lastStepAt: ev?.at ?? null,
      },
      now,
    )
    if (stage) due.push({ candidateId: r.id, stage })
  }
  return due
}

export type NudgeSendResult = { status: 'sent' | 'skipped' | 'failed'; reason?: string; stage?: NudgeStage }

/**
 * Sends the drop-off email for one candidate if they are still incomplete, still stalled on a stage we have not
 * emailed, and have not unsubscribed. Marks the stage only after Resend accepts the send.
 */
export async function sendOnboardingNudge(db: ServiceClient, candidateId: string, now: Date = new Date()): Promise<NudgeSendResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, full_name, created_at, resume_path, email_frequency, onboarding_completed_at, last_nudge_at, last_nudge_stage')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  if (c.onboarding_completed_at) return { status: 'skipped', reason: 'onboarded' }
  if (c.email_frequency === 'off') return { status: 'skipped', reason: 'unsubscribed' }

  const { data: profile } = await db.from('profiles').select('email, exclude_from_tracking').eq('id', c.user_id).maybeSingle()
  if (profile?.exclude_from_tracking) return { status: 'skipped', reason: 'internal' }
  if (!profile?.email) return { status: 'skipped', reason: 'no email' }

  const { data: ev } = await db
    .from('product_events')
    .select('properties, created_at')
    .eq('user_id', c.user_id)
    .eq('name', 'onboarding_step')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  const stage = dueForNudge(
    {
      createdAt: c.created_at,
      lastNudgeStage: c.last_nudge_stage,
      lastStep: inferredLastStep(stepFromEvent(ev?.properties), c.resume_path),
      lastStepAt: ev?.created_at ?? null,
    },
    now,
  )
  if (!stage) return { status: 'skipped', reason: 'not due' }

  const unsubscribe = unsubscribeUrl(candidateId)
  const email = renderOnboardingNudge({ stage, name: c.full_name, unsubscribe })
  const result = await sendEmail({
    to: profile.email,
    ...email,
    idempotencyKey: `onboarding-nudge:${candidateId}:${stage}`,
    unsubscribeUrl: unsubscribe,
    track: { candidateId, kind: 'onboarding_nudge' },
  })
  if (!result.sent) return { status: 'failed', reason: result.reason, stage }

  await db.from('candidates').update({ last_nudge_at: now.toISOString(), last_nudge_stage: stage }).eq('id', candidateId)
  await track(db, { name: 'email_sent', userId: c.user_id, properties: { kind: 'onboarding_nudge', stage } })
  return { status: 'sent', stage }
}
