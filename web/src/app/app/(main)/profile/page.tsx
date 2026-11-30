import { ProfileForm } from '@/components/app/profile-form'
import { RefreshPoller } from '@/components/app/refresh-poller'
import { ResumeUpload } from '@/components/app/resume-upload'
import { requireUser } from '@/lib/auth'
import { emptyProfile, readPreferences, readProfile } from '@/lib/candidate/profile'
import { getOrCreateCandidate } from '@/lib/candidate/server'

// The resume upload action reads the PDF in the background after responding, which can take a while.
export const maxDuration = 120

export default async function ProfilePage() {
  const user = await requireUser('/app/profile')
  const candidate = await getOrCreateCandidate(user)
  const profile = readProfile(candidate.parsed_profile) ?? emptyProfile()

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-hunt text-3xl font-bold text-black">Your profile</h1>
      <p className="mb-8 mt-2 text-gray-600">Everything we match on. Changes take effect on your next set of matches.</p>

      <section className="mb-6 rounded-2xl border border-gray-200 bg-white p-6">
        <h2 className="font-hunt text-lg font-bold text-black">Resume</h2>
        <p className="mb-4 mt-1 text-sm text-gray-500">
          {candidate.parse_status === 'pending'
            ? 'Reading your new resume…'
            : candidate.parse_status === 'failed'
              ? candidate.parse_error
              : candidate.resume_path
                ? 'Upload a new PDF to replace it. We will re-read it and update your profile.'
                : 'Add a resume and we will fill in your experience for you, or add it by hand under Work history below.'}
        </p>
        <ResumeUpload userId={user.id} compact />
        {candidate.parse_status === 'pending' && <RefreshPoller everyMs={3000} maxTimes={40} />}
      </section>

      <ProfileForm
        key={candidate.parse_status + (candidate.resume_path ?? '')}
        mode="edit"
        initial={{ fullName: candidate.full_name, profile, preferences: readPreferences(candidate.preferences, profile) }}
      />
    </div>
  )
}
