import { generateText, Output } from 'ai'
import { aiConfigured, embedTexts, fastModel, toPgVector } from '@/lib/ai/models'
import type { ServiceClient } from '@/lib/supabase/service'
import { candidateEmbeddingText, normalizeResumeProfile, readPreferences, readProfile, resumeProfileSchema, type ResumeProfile } from './profile'

export const RESUME_BUCKET = 'resumes'

const PROMPT = [
  'You read resumes the way a great tech recruiter does.',
  'Extract a structured profile from the attached resume. Be factual: only use what the resume says.',
  'For seniority, judge the level of their most recent role from title and scope, not years alone.',
  'For each role, keep every bullet the resume lists as a separate highlight. Do not drop or merge them to be brief.',
  'Skills should be concrete (programming languages, frameworks, tools, domains), not soft skills.',
  'Languages are spoken or written human languages named on the resume (English, German, Mandarin). Never programming languages. Empty if none are named.',
  'desiredSalary is a yearly figure only when the resume states a desired, expected or target salary. Convert monthly to yearly. Do not use current or last pay unless the resume says that is what they want. Null if none is listed.',
].join('\n')

/** Parses the candidate's uploaded PDF and stores the profile. Failures are recorded, never thrown past the caller. */
export async function parseResume(db: ServiceClient, candidateId: string): Promise<{ ok: boolean; error?: string }> {
  const { data: candidate, error } = await db
    .from('candidates')
    .select('id, resume_path, full_name, preferences, onboarding_completed_at')
    .eq('id', candidateId)
    .single()
  if (error || !candidate) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)

  const fail = async (message: string) => {
    await db.from('candidates').update({ parse_status: 'failed', parse_error: message }).eq('id', candidateId)
    return { ok: false, error: message }
  }
  if (!candidate.resume_path) return fail('No resume uploaded')
  if (!aiConfigured()) return fail('Resume parsing is not configured yet. Fill in your profile below instead.')

  const { data: file, error: dlError } = await db.storage.from(RESUME_BUCKET).download(candidate.resume_path)
  if (dlError || !file) return fail('We could not read the uploaded file. Please upload it again.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length < 200 || String.fromCharCode(...bytes.slice(0, 4)) !== '%PDF') return fail('That file is not a valid PDF.')

  let profile: ResumeProfile
  try {
    const { output } = await generateText({
      model: fastModel(),
      output: Output.object({ schema: resumeProfileSchema }),
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'file', data: bytes, mediaType: 'application/pdf', filename: 'resume.pdf' },
          ],
        },
      ],
    })
    profile = normalizeResumeProfile(output)
  } catch (err) {
    // Transient provider errors should retry via the task; a schema miss on a weird resume should not.
    if (err instanceof Error && /rate|quota|timeout|ECONN|fetch failed|5\d\d/i.test(err.message)) throw err
    return fail('We could not read this resume automatically. Fill in your profile below instead.')
  }

  if (!profile.headline && !profile.skills.length && !profile.experience.length) {
    return fail('This resume looks empty or is a scanned image. Fill in your profile below instead.')
  }
  // During onboarding, copy a listed salary target into preferences so a refresh skips asking for it.
  const savedPrefs = candidate.preferences && typeof candidate.preferences === 'object' ? (candidate.preferences as Record<string, unknown>) : {}
  const copySalary = !candidate.onboarding_completed_at && !!profile.desiredSalary && savedPrefs.minSalary == null
  const { error: upError } = await db
    .from('candidates')
    .update({
      parsed_profile: profile,
      full_name: candidate.full_name ?? profile.fullName,
      parse_status: 'parsed',
      parse_error: null,
      ...(copySalary
        ? { preferences: readPreferences({ ...savedPrefs, minSalary: profile.desiredSalary, salaryCurrency: profile.desiredSalaryCurrency }, profile) }
        : {}),
    })
    .eq('id', candidateId)
  if (upError) throw upError
  // The profile is usable now; the embedding only matters for matching, and saving the profile redoes it, so it never fails or delays the parse.
  await refreshCandidateEmbedding(db, candidateId).catch((err) => console.error('embed candidate failed', { candidateId, err }))
  return { ok: true }
}

/** Re-embeds after any profile or preference change. Skipped quietly when AI isn't configured. */
export async function refreshCandidateEmbedding(db: ServiceClient, candidateId: string): Promise<boolean> {
  if (!aiConfigured()) return false
  const { data: c } = await db.from('candidates').select('parsed_profile, preferences').eq('id', candidateId).single()
  const profile = readProfile(c?.parsed_profile)
  if (!c || !profile) return false
  const text = candidateEmbeddingText(profile, readPreferences(c.preferences, profile))
  const [vector] = await embedTexts([text], 'RETRIEVAL_QUERY')
  const { error } = await db.from('candidates').update({ embedding: toPgVector(vector) }).eq('id', candidateId)
  if (error) throw error
  return true
}
