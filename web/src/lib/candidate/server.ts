import 'server-only'
import type { User } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/service'

/** Every signed-in user gets exactly one candidate row; created lazily on first visit to /app. */
export async function getOrCreateCandidate(user: User) {
  const db = createServiceClient()
  const columns =
    'id, user_id, full_name, resume_path, parse_status, parse_error, parsed_profile, preferences, onboarding_completed_at, email_frequency, last_matched_at, created_at, updated_at'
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
