import { redirect } from 'next/navigation'
import { OnboardingFlow } from '@/components/app/onboarding-flow'
import { ParseWaiting } from '@/components/app/parse-waiting'
import { ResumeUpload } from '@/components/app/resume-upload'
import { requireUser } from '@/lib/auth'
import { emptyProfile, readPreferences, readProfile } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'

// The resume upload action reads the PDF in the background after responding, which can take a while.
export const maxDuration = 120

/** A parse that has been pending this long died with its function; stop spinning and let them fill in the profile. */
const PARSE_STALE_MS = 150_000
const isStale = (updatedAt: string) => Date.now() - new Date(updatedAt).getTime() > PARSE_STALE_MS

export default async function OnboardingPage() {
  const user = await requireUser('/app/onboarding')
  const candidate = await getOrCreateCandidate(user)
  if (candidate.onboarding_completed_at) redirect('/app/matches')

  const profile = readProfile(candidate.parsed_profile)
  const stalled = candidate.parse_status === 'pending' && isStale(candidate.updated_at)
  const failed = candidate.parse_status === 'failed' || stalled
  const parseError = stalled ? 'Reading your resume took too long. Fill in your profile below, or try uploading again later.' : candidate.parse_error

  let content: React.ReactNode
  if (candidate.parse_status === 'pending' && !profile && !stalled) {
    content = <ParseWaiting />
  } else if (profile || failed) {
    const p = profile ?? emptyProfile()
    content = (
      <OnboardingFlow
        parseNotice={failed ? parseError : null}
        initial={{ fullName: candidate.full_name ?? p.fullName, profile: p, preferences: readPreferences(candidate.preferences, profile) }}
      />
    )
  } else {
    content = (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="mb-8 text-center">
          <h1 className="font-hunt text-3xl font-bold text-black md:text-4xl">Let&apos;s start with your background</h1>
          <p className="mt-4 text-lg leading-relaxed text-gray-600">
            Upload your resume and we&apos;ll read it the way a great recruiter would, then ask a few quick follow-ups.
          </p>
        </div>
        <ResumeUpload userId={user.id} />
      </div>
    )
  }

  return <main className="mx-auto max-w-2xl px-4 py-8 sm:px-5 sm:py-12">{content}</main>
}
