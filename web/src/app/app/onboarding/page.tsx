import { redirect } from 'next/navigation'
import { OnboardingFlow, type OnboardingInitial } from '@/components/app/onboarding-flow'
import { TrackOnce } from '@/components/app/track-once'
import { PageExit } from '@/components/motion/page-transition'
import { requireUser } from '@/lib/auth'
import { ensureStripeCustomer } from '@/lib/billing/stripe'
import { emptyProfile, hasProfileContent, readPreferences, readProfile } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'

// The resume upload action reads the PDF in the background after responding, which can take a while.
export const maxDuration = 120

/** A parse that has been pending this long died with its function; stop waiting and let them fill in the profile. */
const PARSE_STALE_MS = 150_000
const isStale = (updatedAt: string) => Date.now() - new Date(updatedAt).getTime() > PARSE_STALE_MS

export default async function OnboardingPage() {
  const user = await requireUser('/app/onboarding')
  const [candidate] = await Promise.all([getOrCreateCandidate(user), ensureStripeCustomer(user)])
  if (candidate.onboarding_completed_at) redirect('/app/matches')

  // New accounts hold a blank profile, which must not count as "resume already read".
  const read = readProfile(candidate.parsed_profile)
  const saved = hasProfileContent(read) ? read : null
  const stalled = candidate.parse_status === 'pending' && isStale(candidate.updated_at)
  const failed = candidate.parse_status === 'failed' || stalled

  // The flow moves between upload, questions and review in the browser; this only says where they left off.
  const parse: OnboardingInitial['parse'] = failed
    ? {
        status: 'failed',
        profile: saved,
        error: stalled ? 'Reading your resume took too long. Try again below, or fill in your profile yourself.' : candidate.parse_error,
      }
    : candidate.parse_status === 'pending'
      ? { status: 'pending', profile: null, error: null }
      : saved
        ? { status: 'parsed', profile: saved, error: null }
        : { status: 'idle', profile: null, error: null }

  return (
    <PageExit>
    <main className="mx-auto max-w-2xl px-4 py-5 sm:px-5 sm:py-7">
      <TrackOnce name="onboarding_started" onceKey="hunt.onboarding_started" />
      <OnboardingFlow
        userId={user.id}
        initial={{
          fullName: candidate.full_name ?? saved?.fullName ?? null,
          profile: saved ?? emptyProfile(),
          preferences: readPreferences(candidate.preferences, saved),
          parse,
          // A read that died with its function left a resume nobody looked at again. The flow re-reads it on arrival.
          resume: { exists: !!candidate.resume_path, stalled: stalled && !!candidate.resume_path },
        }}
      />
    </main>
    </PageExit>
  )
}
