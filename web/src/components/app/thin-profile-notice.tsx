import Link from 'next/link'

/**
 * Shown to someone whose profile has too little on it for us to call any job a strong match (see `isThinProfile`). They
 * would otherwise see only stretches and not know why.
 */
export function ThinProfileNotice() {
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
      <p className="text-sm font-medium text-amber-900">Your profile is light on detail</p>
      <p className="mt-0.5 text-sm text-amber-800">
        Without your work history or a resume we can&apos;t tell how well a role fits, so none of these can be a strong match yet.{' '}
        <Link href="/app/profile" className="font-semibold underline underline-offset-2 hover:text-amber-950">
          Add your resume or work history
        </Link>
      </p>
    </div>
  )
}
