import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getOrCreateCandidate } from '@/lib/candidate/server'

export default async function AppHome() {
  const candidate = await getOrCreateCandidate(await requireUser())
  redirect(candidate.onboarding_completed_at ? '/app/matches' : '/app/onboarding')
}
