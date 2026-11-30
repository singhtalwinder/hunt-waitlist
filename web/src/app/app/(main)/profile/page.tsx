import { ProfileForm } from '@/components/app/profile-form'
import { ProfileNav } from '@/components/app/profile-nav'
import { PageExit } from '@/components/motion/page-transition'
import { RefreshPoller } from '@/components/app/refresh-poller'
import { ResumeUpload, type CurrentResume } from '@/components/app/resume-upload'
import { requireUser } from '@/lib/auth'
import { RESUME_BUCKET } from '@/lib/candidate/parse'
import { resumeFileName } from '@/lib/candidate/resume-file'
import { emptyProfile, readPreferences, readProfile } from '@/lib/candidate/profile'
import { requireOnboardedCandidate } from '@/lib/candidate/server'
import { createServiceClient } from '@/lib/supabase/service'

// The resume upload action reads the PDF in the background after responding, which can take a while.
export const maxDuration = 120

const NAV_ITEMS = [
  { id: 'resume', label: 'Resume' },
  { id: 'about', label: 'About you' },
  { id: 'work-history', label: 'Work history' },
  { id: 'paths', label: 'Where you fit' },
  { id: 'preferences', label: 'What you want' },
  { id: 'matching', label: 'Match settings' },
]

/** The stored PDF's size, upload time and a short-lived link to open it. Null if the file is gone from storage. */
async function readResumeFile(path: string): Promise<CurrentResume | null> {
  const db = createServiceClient()
  const slash = path.lastIndexOf('/')
  const folder = path.slice(0, slash)
  const name = path.slice(slash + 1)
  const [{ data: files }, { data: signed }] = await Promise.all([
    db.storage.from(RESUME_BUCKET).list(folder, { search: name, limit: 5 }),
    db.storage.from(RESUME_BUCKET).createSignedUrl(path, 60 * 60),
  ])
  const file = files?.find((f) => f.name === name)
  if (!file || !signed?.signedUrl) return null
  const size = Number(file.metadata?.size)
  return { name: resumeFileName(path), url: signed.signedUrl, sizeBytes: Number.isFinite(size) ? size : null, uploadedAt: file.created_at ?? file.updated_at ?? null }
}

export default async function ProfilePage() {
  const user = await requireUser('/app/profile')
  const candidate = await requireOnboardedCandidate(user)
  const profile = readProfile(candidate.parsed_profile) ?? emptyProfile()
  const resume = candidate.resume_path ? await readResumeFile(candidate.resume_path) : null

  return (
    <PageExit>
    <div className="mx-auto max-w-5xl">
      <h1 className="fade-up font-hunt text-3xl font-bold text-black">Your profile</h1>
      <p style={{ '--i': 1 } as React.CSSProperties} className="fade-up mb-8 mt-2 text-gray-600">Everything we match on. Changes take effect on your next set of matches.</p>

      <div className="lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
      <aside style={{ '--i': 2 } as React.CSSProperties} className="fade-up">
        <ProfileNav items={NAV_ITEMS} />
      </aside>

      <div className="max-w-2xl">
      <section id="resume" style={{ '--i': 2 } as React.CSSProperties} className="fade-up mb-6 scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-6">
        <h2 className="font-hunt text-lg font-bold text-black">Resume</h2>
        <p className="mb-4 mt-1 text-sm text-gray-500">
          {candidate.parse_status === 'pending'
            ? 'Reading your new resume…'
            : candidate.parse_status === 'failed'
              ? candidate.parse_error
              : candidate.resume_path
                ? 'Change it to upload a new PDF. We will re-read it and update your profile.'
                : 'Add a resume and we will fill in your experience for you, or add it by hand under Work history below.'}
        </p>
        <ResumeUpload userId={user.id} compact current={resume} />
        {candidate.parse_status === 'pending' && <RefreshPoller everyMs={3000} maxTimes={40} />}
      </section>

      <div style={{ '--i': 3 } as React.CSSProperties} className="fade-up">
        <ProfileForm
          key={candidate.parse_status + (candidate.resume_path ?? '')}
          mode="edit"
          initial={{ fullName: candidate.full_name, profile, preferences: readPreferences(candidate.preferences, profile) }}
        />
      </div>
      </div>
      </div>
    </div>
    </PageExit>
  )
}
