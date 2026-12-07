import 'server-only'
import type { User } from '@supabase/supabase-js'
import { redirect } from 'next/navigation'
import { createServiceClient } from '@/lib/supabase/service'

/** Every signed-in user gets exactly one candidate row; created lazily on first visit to /app. */
export async function getOrCreateCandidate(user: User) {
  const db = createServiceClient()
  const columns =
    'id, user_id, full_name, resume_path, parse_status, parse_error, parsed_profile, preferences, onboarding_completed_at, email_frequency, notify_when_matches, last_matched_at, created_at, updated_at'
  const { data: existing, error } = await db.from('candidates').select(columns).eq('user_id', user.id).maybeSingle()
  if (error) throw error
  if (existing) return existing

  const { error: insertError } = await db
    .from('candidates')
    .upsert({ user_id: user.id, full_name: (user.user_metadata?.full_name as string | undefined) ?? null }, { onConflict: 'user_id', ignoreDuplicates: true })
  if (insertError) throw insertError
  const { data, error: readError } = await db.from('candidates').select(columns).eq('user_id', user.id).single()
  if (readError) throw readError
  return data
}

export type CandidateRow = Awaited<ReturnType<typeof getOrCreateCandidate>>

/**
 * Candidate for pages that need a finished profile; unfinished users are sent back to onboarding.
 * Lives in the page (not a layout) so the check shares the page's single candidate read and never
 * delays the page from starting, which a layout that awaits before rendering its children would.
 */
export async function requireOnboardedCandidate(user: User): Promise<CandidateRow> {
  const candidate = await getOrCreateCandidate(user)
  if (!candidate.onboarding_completed_at) redirect('/app/onboarding')
  return candidate
}
