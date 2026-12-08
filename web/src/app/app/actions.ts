'use server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { after } from 'next/server'
import { z } from 'zod'
import { requireUser } from '@/lib/auth'
import { parseResume, RESUME_BUCKET } from '@/lib/candidate/parse'
import { buildResumePath, isPdfBytes, RESUME_MAX_BYTES } from '@/lib/candidate/resume-file'
import { suggestCareerPaths, type CareerPath } from '@/lib/candidate/paths'
import { deriveSkills } from '@/lib/candidate/derive-skills'
import { yearsFromHistory } from '@/lib/candidate/history'
import { normalizeLocationPreferences, preferencesSchema, resumeProfileSchema } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'
import { searchJobTitles } from '@/lib/candidate/titles'
import { requestContext } from '@/lib/analytics/context'
import { track } from '@/lib/analytics/track'
import { createServiceClient } from '@/lib/supabase/service'
import { dispatchMatch, readMatchRun, runInline, type MatchRunState } from '@/lib/trigger/dispatch'

export type ActionResult = { ok: boolean; message: string }

/**
 * Parses the resume after the response is sent, in this deployment. It deliberately doesn't go through
 * Trigger.dev: a queued run on a worker that isn't deployed or configured never finishes, which left
 * people on "Checking resume" forever. Any failure ends as a user-facing message, never a stuck spinner.
 */
function parseInBackground(candidateId: string) {
  after(async () => {
    const db = createServiceClient()
    try {
      const parsed = await parseResume(db, candidateId)
      // A new resume rewrites the profile, so an account that is already searching starts over on it.
      if (parsed.ok) await restartSearchIfOnboarded(db, candidateId)
    } catch (err) {
      console.error('parse-resume failed', { candidateId, err })
      await db
        .from('candidates')
        .update({ parse_status: 'failed', parse_error: 'Resume parsing is having trouble right now. Fill in your profile below, or try again later.' })
        .eq('id', candidateId)
    }
  })
}

/** Re-embeds and re-matches from the current profile. The matches page shows "updating" until it finishes. */
async function restartSearchIfOnboarded(db: ReturnType<typeof createServiceClient>, candidateId: string) {
  const { data } = await db.from('candidates').select('onboarding_completed_at').eq('id', candidateId).maybeSingle()
  if (!data?.onboarding_completed_at) return
  await db.from('candidates').update({ last_matched_at: null }).eq('id', candidateId)
  await enqueueMatch(candidateId, { reason: 'profile' }).catch((err) => console.error('restart search failed', { candidateId, err }))
}

async function currentCandidate() {
  const user = await requireUser()
  return { user, candidate: await getOrCreateCandidate(user) }
}

/**
 * The PDF is posted to this action, then we write it to Storage from the server. Browsers in some
 * networks (seen from Congo on Android Chrome) cannot reach supabase.co at all, which showed up as
 * "Upload failed: Failed to fetch" after a tiny valid PDF. Hunt itself loaded, so same-origin works.
 */
export async function submitResume(formData: FormData): Promise<ActionResult> {
  const user = await requireUser()
  const file = formData.get('file')
  if (!(file instanceof Blob) || file.size < 1) return { ok: false, message: 'Choose a PDF to upload.' }
  if (file.size > RESUME_MAX_BYTES) return { ok: false, message: 'That file is over 5 MB. Try exporting a smaller PDF.' }
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!isPdfBytes(bytes)) return { ok: false, message: 'Please upload a PDF. Export from Word or Google Docs with “Save as PDF”.' }
  const path = buildResumePath(user.id, file instanceof File ? file.name : 'resume.pdf')
  const db = createServiceClient()
  const { error: upError } = await db.storage.from(RESUME_BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false })
  if (upError) {
    console.error('resume storage upload failed', { userId: user.id, message: upError.message })
    return { ok: false, message: 'Upload failed. Check your connection and try again.' }
  }
  const update = { resume_path: path, parse_status: 'pending', parse_error: null }
  // The row almost always exists already, so go straight to the update instead of reading it first.
  let { data, error } = await db.from('candidates').update(update).eq('user_id', user.id).select('id').maybeSingle()
  if (!error && !data) {
    const candidate = await getOrCreateCandidate(user)
    ;({ data, error } = await db.from('candidates').update(update).eq('id', candidate.id).select('id').maybeSingle())
  }
  if (error || !data) return { ok: false, message: error?.message ?? 'Could not save your resume.' }
  await track(db, { name: 'resume_uploaded', userId: user.id, properties: await requestContext() })
  parseInBackground(data.id)
  return { ok: true, message: 'Uploaded' }
}

/** Detaches the uploaded PDF and deletes it. The profile already built from it stays; it is editable below. */
export async function removeResume(): Promise<ActionResult> {
  const { candidate } = await currentCandidate()
  if (!candidate.resume_path) return { ok: true, message: 'Removed' }
  const db = createServiceClient()
  const { error } = await db.from('candidates').update({ resume_path: null, parse_status: 'none', parse_error: null }).eq('id', candidate.id)
  if (error) return { ok: false, message: error.message }
  await db.storage.from('resumes').remove([candidate.resume_path]).catch((err) => console.error('remove resume file failed', err))
  refresh()
  return { ok: true, message: 'Removed' }
}

export async function retryParse(): Promise<ActionResult> {
  const { candidate } = await currentCandidate()
  if (!candidate.resume_path) return { ok: false, message: 'Upload a resume first.' }
  await createServiceClient().from('candidates').update({ parse_status: 'pending', parse_error: null }).eq('id', candidate.id)
  parseInBackground(candidate.id)
  refresh()
  return { ok: true, message: 'Retrying' }
}

const saveSchema = z.object({
  fullName: z.string().trim().max(120).nullable(),
  profile: resumeProfileSchema,
  preferences: preferencesSchema,
})
export type SaveProfileInput = z.infer<typeof saveSchema>

async function persistProfile(input: SaveProfileInput, completeOnboarding: boolean): Promise<ActionResult & { candidateId?: string }> {
  const parsed = saveSchema.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, message: `${issue.path.join('.') || 'Profile'}: ${issue.message}` }
  }
  const { user, candidate } = await currentCandidate()
  const { fullName } = parsed.data
  // The only way past an empty work history is saying so.
  if (!parsed.data.profile.experience.length && !parsed.data.preferences.freshGraduate) {
    return { ok: false, message: "Work history: add at least one role, or tell us you're a fresh graduate." }
  }
  // Skills are never asked for. Without a resume they come from the work history; a missing years figure does too.
  const history = parsed.data.profile
  const profile = {
    ...history,
    skills: history.skills.length >= 3 ? history.skills : await deriveSkills(history),
    yearsExperience: history.yearsExperience ?? (history.experience.length ? yearsFromHistory(history.experience) : null),
  }
  const preferences = normalizeLocationPreferences(parsed.data.preferences, profile)
  const db = createServiceClient()
  const finishing = completeOnboarding && !candidate.onboarding_completed_at
  const { error } = await db
    .from('candidates')
    .update({
      full_name: fullName || profile.fullName,
      parsed_profile: profile,
      preferences,
      // Clears "last matched" so the matches page says it is updating instead of "no matches" while the re-match runs.
      last_matched_at: null,
      ...(finishing ? { onboarding_completed_at: new Date().toISOString() } : {}),
    })
    .eq('id', candidate.id)
  if (error) return { ok: false, message: error.message }
  if (finishing) await track(db, { name: 'onboarding_completed', userId: user.id, properties: await requestContext() })

  // The worker embeds, then matches. Enqueue before the response (and before redirect) so a best-effort
  // `after()` can't lose the first run. Inline matching is the slow path, so that still goes in `after()`.
  const reason = completeOnboarding ? 'onboarding' : 'profile'
  await enqueueMatch(candidate.id, { reason }).catch((err) => console.error('dispatch match failed', { candidateId: candidate.id, err }))
  return { ok: true, message: 'Saved', candidateId: candidate.id }
}

export async function completeOnboarding(input: SaveProfileInput): Promise<ActionResult> {
  const result = await persistProfile(input, true)
  if (!result.ok) return result
  redirect('/app/matches?welcome=1')
}

/** For someone stuck on "Finding your first matches" because the first run failed: match again. */
export async function retryMatch(): Promise<ActionResult> {
  const { candidate } = await currentCandidate()
  if (!candidate.onboarding_completed_at) return { ok: false, message: 'Finish setting up your profile first.' }
  // Bumps updated_at so the stall clock restarts; last_matched_at is already null while they're stuck.
  await createServiceClient().from('candidates').update({ last_matched_at: null }).eq('id', candidate.id)
  try {
    await enqueueMatch(candidate.id, { reason: 'onboarding', force: true })
  } catch (err) {
    console.error('retry match failed', { candidateId: candidate.id, err })
    return { ok: false, message: 'We could not start matching. Try again in a moment.' }
  }
  return { ok: true, message: 'Matching again' }
}

/**
 * The "Load new jobs" button on the matches page. Matching no longer runs on a schedule, so this is how someone who is
 * logged in gets what has been posted since their last run (it only scores jobs they have no match for yet).
 */
export async function loadNewJobs(): Promise<ActionResult & { runId?: string }> {
  const { candidate } = await currentCandidate()
  if (!candidate.onboarding_completed_at) return { ok: false, message: 'Finish setting up your profile first.' }
  try {
    const runId = await enqueueMatch(candidate.id, { reason: 'nightly' })
    return { ok: true, message: 'Looking for new jobs', runId: runId ?? undefined }
  } catch (err) {
    console.error('load new jobs failed', { candidateId: candidate.id, err })
    return { ok: false, message: 'We could not start looking. Try again in a moment.' }
  }
}

/** How a "Load new jobs" run is going, so the button can say it failed instead of waiting out its timer. */
export async function loadNewJobsStatus(runId: string): Promise<MatchRunState> {
  const { candidate } = await currentCandidate()
  return readMatchRun(candidate.id, runId)
}

/**
 * Trigger enqueue is fast and must complete; inline matching is the slow path and belongs in `after()`. Returns the
 * Trigger run id, or null when the work runs inline (there is no run to ask about).
 */
async function enqueueMatch(candidateId: string, options: { reason: 'onboarding' | 'profile' | 'nightly'; force?: boolean }): Promise<string | null> {
  if (runInline()) {
    after(() =>
      dispatchMatch(candidateId, options).catch((err) => console.error('inline match failed', { candidateId, err })),
    )
    return null
  }
  const handle = await dispatchMatch(candidateId, options)
  return 'id' in handle ? handle.id : null
}

/** Turns the 9am/6pm new-match emails on or off. They are on by default. */
export async function setMatchAlert(on: boolean): Promise<ActionResult> {
  const { candidate } = await currentCandidate()
  if (!candidate.onboarding_completed_at) return { ok: false, message: 'Finish setting up your profile first.' }
  const { error } = await createServiceClient().from('candidates').update({ notify_when_matches: !!on }).eq('id', candidate.id)
  if (error) return { ok: false, message: 'We could not save that. Try again in a moment.' }
  return { ok: true, message: on ? 'We will email you' : 'Turned off' }
}

export async function saveProfile(input: SaveProfileInput): Promise<ActionResult> {
  const result = await persistProfile(input, false)
  if (result.ok) refresh()
  return result.ok ? { ok: true, message: 'Saved. Your matches are being refreshed.' } : result
}

const STATES = ['new', 'saved', 'dismissed', 'applied'] as const

export async function setMatchState(matchId: string, state: (typeof STATES)[number]): Promise<ActionResult> {
  if (!STATES.includes(state)) return { ok: false, message: 'Invalid state' }
  const { candidate } = await currentCandidate()
  const { error } = await createServiceClient()
    .from('matches')
    .update({ state })
    .eq('id', matchId)
    .eq('candidate_id', candidate.id)
  if (error) return { ok: false, message: error.message }
  refresh()
  return { ok: true, message: state }
}

/** Erases everything: resume files, Stripe subscription, then the auth user (rows cascade from it). */
export async function deleteAccount(confirmation: string): Promise<ActionResult> {
  if (confirmation !== 'delete') return { ok: false, message: 'Type "delete" to confirm.' }
  const user = await requireUser()
  const db = createServiceClient()

  const { data: files } = await db.storage.from('resumes').list(user.id, { limit: 1000 })
  if (files?.length) await db.storage.from('resumes').remove(files.map((f) => `${user.id}/${f.name}`))

  const { data: sub } = await db.from('subscriptions').select('stripe_subscription_id, status').eq('user_id', user.id).maybeSingle()
  if (sub?.stripe_subscription_id && sub.status !== 'canceled' && process.env.STRIPE_SECRET_KEY) {
    const { stripe } = await import('@/lib/billing/stripe')
    await stripe().subscriptions.cancel(sub.stripe_subscription_id).catch((err) => console.error('cancel subscription failed', err))
  }

  const { error } = await db.auth.admin.deleteUser(user.id)
  if (error) return { ok: false, message: error.message }
  const { createClient } = await import('@/lib/supabase/server')
  await (await createClient()).auth.signOut()
  redirect('/?deleted=1')
}

const suggestSchema = z.object({
  profile: resumeProfileSchema,
  preferences: preferencesSchema.pick({ direction: true, strengths: true, track: true, avoid: true, targetRoles: true, notes: true, careerChange: true }),
})

/** Career paths that line up what their history shows with what they told us they want. Empty on any failure. */
export async function suggestPaths(input: z.input<typeof suggestSchema>): Promise<{ paths: CareerPath[] }> {
  await requireUser()
  const parsed = suggestSchema.safeParse(input)
  if (!parsed.success) return { paths: [] }
  try {
    return { paths: await suggestCareerPaths(parsed.data.profile, parsed.data.preferences) }
  } catch (err) {
    console.error('suggest career paths failed', err)
    return { paths: [] }
  }
}

/** Job titles from the roles we've collected, for the "titles you want" picker. Empty query returns a corpus the picker can filter instantly. */
export async function suggestTitles(query: string): Promise<string[]> {
  await requireUser()
  try {
    const q = typeof query === 'string' ? query : ''
    return await searchJobTitles(createServiceClient(), q, q.trim() ? 12 : 80)
  } catch (err) {
    console.error('suggest titles failed', err)
    return []
  }
}
