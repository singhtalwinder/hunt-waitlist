import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { getOrCreateCandidate } from '@/lib/candidate/server'

/** Everything past onboarding needs a profile to be useful, so unfinished users are sent back. */
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const candidate = await getOrCreateCandidate(await requireUser())
  if (!candidate.onboarding_completed_at) redirect('/app/onboarding')
  return <main className="mx-auto max-w-5xl px-4 py-6 sm:px-5 sm:py-10">{children}</main>
}
