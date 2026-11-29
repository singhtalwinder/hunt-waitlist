import { redirect } from 'next/navigation'
import { OnboardingFlow } from '@/components/app/onboarding-flow'
import { ParseWaiting } from '@/components/app/parse-waiting'
import { ResumeUpload } from '@/components/app/resume-upload'
import { requireUser } from '@/lib/auth'
import { emptyProfile, readPreferences, readProfile } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'

export default async function OnboardingPage() {
  const user = await requireUser('/app/onboarding')
  const candidate = await getOrCreateCandidate(user)
  if (candidate.onboarding_completed_at) redirect('/app/matches')

  const profile = readProfile(candidate.parsed_profile)
  const failed = candidate.parse_status === 'failed'

  let content: React.ReactNode
  if (candidate.parse_status === 'pending' && !profile) {
    content = <ParseWaiting />
  } else if (profile || failed) {
    const p = profile ?? emptyProfile()
    content = (
      <OnboardingFlow
        parseNotice={failed ? candidate.parse_error : null}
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
