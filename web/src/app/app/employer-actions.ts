'use server'

import { refresh } from 'next/cache'
import { after } from 'next/server'
import { z } from 'zod'
import { track } from '@/lib/analytics/track'
import { requireUser } from '@/lib/auth'
import { getOrCreateCandidate } from '@/lib/candidate/server'
import { describeSubmission, isWorking, SUBMISSIONS_PER_DAY } from '@/lib/candidate/employer-submissions'
import { cleanCompanyName, MAX_SUBMISSION_INPUT, normalizeSubmission } from '@/lib/engine/submissions'
import { createServiceClient } from '@/lib/supabase/service'
import { dispatchEmployerSubmission } from '@/lib/trigger/dispatch'

export type SubmitEmployerResult = { ok: boolean; message: string }

const inputSchema = z.object({
  url: z.string().max(MAX_SUBMISSION_INPUT * 2),
  companyName: z.string().max(300).optional(),
})

const DAY_MS = 24 * 3600_000
const LIMIT_MESSAGE = `You’ve added ${SUBMISSIONS_PER_DAY} employers in the last day. Try again tomorrow.`
const GENERIC_ERROR = 'We couldn’t save that. Try again in a moment.'

/** Starts the check in the background; if even starting fails, the row says so instead of sitting on "Checking…". */
function checkInBackground(submissionId: string) {
  after(async () => {
    try {
      await dispatchEmployerSubmission(submissionId)
    } catch (err) {
      console.error('employer submission dispatch failed', { submissionId, err })
      await createServiceClient()
        .from('employer_submissions')
        .update({ status: 'failed', detail: 'We couldn’t start checking that one. Try again in a while.', checked_at: new Date().toISOString() })
        .eq('id', submissionId)
        .in('status', ['pending', 'checking'])
    }
  })
}

/**
 * "Add my employer": a signed-in person pastes a company's careers URL, we record it and check it in the background.
 * The URL is normalised and refused here if it can't be a public employer site (the worker checks again before fetching),
 * and each person gets SUBMISSIONS_PER_DAY submissions per rolling 24 hours, counted from the table.
 */
export async function submitEmployer(input: { url: string; companyName?: string }): Promise<SubmitEmployerResult> {
  const user = await requireUser('/app/settings')
  const parsed = inputSchema.safeParse(input)
  const db = createServiceClient()
  if (!parsed.success) return { ok: false, message: 'Paste the link to the company’s careers page.' }

  const target = normalizeSubmission(parsed.data.url)
  if (!target.ok) {
    await track(db, { name: 'employer_submitted', userId: user.id, properties: { status: 'rejected', reason: target.reason } })
    return { ok: false, message: target.message }
  }

  const since = new Date(Date.now() - DAY_MS).toISOString()
  const recent = () => db.from('employer_submissions').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since)

  const { data: existing, error: existingError } = await db
    .from('employer_submissions')
    .select('id, status, detail, jobs_found, created_at')
    .eq('user_id', user.id)
    .eq('domain', target.domain)
    .maybeSingle()
  if (existingError) {
    console.error('employer submission lookup failed', existingError)
    return { ok: false, message: GENERIC_ERROR }
  }

  const candidate = await getOrCreateCandidate(user)
  const companyName = cleanCompanyName(parsed.data.companyName)
  const { count: before } = await recent()
  if ((before ?? 0) >= SUBMISSIONS_PER_DAY) return { ok: false, message: LIMIT_MESSAGE }

  let submissionId: string
  if (existing) {
    // The same site again is the same lead. Only a check that failed on our side is worth running again.
    if (existing.status !== 'failed') {
      if (isWorking(existing.status)) return { ok: false, message: 'You’ve already added this one. We’re still checking it.' }
      const { text } = describeSubmission({ status: existing.status, detail: existing.detail, jobsFound: existing.jobs_found, createdAt: existing.created_at })
      return { ok: false, message: `You’ve already added this one. ${text}${/[.!?]$/.test(text) ? '' : '.'}` }
    }
    const { error } = await db
      .from('employer_submissions')
      .update({ status: 'pending', detail: null, jobs_found: null, checked_at: null, submitted_url: target.url, company_name: companyName, candidate_id: candidate.id, created_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('status', 'failed')
    if (error) return { ok: false, message: GENERIC_ERROR }
    submissionId = existing.id
  } else {
    const { data, error } = await db
      .from('employer_submissions')
      .insert({ user_id: user.id, candidate_id: candidate.id, submitted_url: target.url, domain: target.domain, company_name: companyName })
      .select('id')
      .single()
    if (error) {
      // Two quick submits of the same site: the unique (user, domain) index caught the second.
      if (error.code === '23505') return { ok: false, message: 'You’ve already added this one.' }
      console.error('employer submission insert failed', error)
      return { ok: false, message: GENERIC_ERROR }
    }
    submissionId = data.id
  }

  // Checked again after writing, so two requests racing past the first count can't both slip under the limit.
  const { count: afterCount } = await recent()
  if ((afterCount ?? 0) > SUBMISSIONS_PER_DAY) {
    await db.from('employer_submissions').delete().eq('id', submissionId).eq('status', 'pending')
    return { ok: false, message: LIMIT_MESSAGE }
  }

  checkInBackground(submissionId)
  refresh()
  return { ok: true, message: 'Thanks. We’re checking it now. This can take a minute or two.' }
}
