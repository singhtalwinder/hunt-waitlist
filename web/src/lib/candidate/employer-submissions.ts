/** Employer submissions as people see them. Pure, so client components can import it. */

export const SUBMISSION_STATUSES = ['pending', 'checking', 'added', 'already_tracked', 'no_jobs_found', 'rejected', 'failed'] as const
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number]

/** How many employers one person can submit per rolling 24 hours. */
export const SUBMISSIONS_PER_DAY = 5

/** Past this a check that never finished is treated as stuck and the person is told so. */
export const STUCK_AFTER_MS = 20 * 60_000

export interface SubmissionView {
  id: string
  url: string
  domain: string
  companyName: string | null
  status: string
  detail: string | null
  jobsFound: number | null
  createdAt: string
}

export const isWorking = (status: string): boolean => status === 'pending' || status === 'checking'

/** What to call it in a list: the name they gave, else the site. A bare ATS board shows as its board address. */
export function submissionLabel(s: Pick<SubmissionView, 'url' | 'domain' | 'companyName'>): string {
  if (s.companyName) return s.companyName
  if (!s.domain.endsWith('.invalid')) return s.domain
  try {
    const u = new URL(s.url)
    return `${u.host}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return s.domain
  }
}

export type Tone = 'working' | 'good' | 'neutral' | 'bad'

/** A short plain-language line for the status of one submission. */
export function describeSubmission(s: Pick<SubmissionView, 'status' | 'detail' | 'jobsFound' | 'createdAt'>, now = Date.now()): { text: string; tone: Tone } {
  switch (s.status) {
    case 'pending':
    case 'checking':
      if (now - Date.parse(s.createdAt) > STUCK_AFTER_MS) return { text: 'This is taking longer than usual. We’ll keep trying in the background.', tone: 'neutral' }
      return { text: 'Checking…', tone: 'working' }
    case 'added':
      return {
        text: s.jobsFound ? `Added: ${s.jobsFound} open ${s.jobsFound === 1 ? 'role' : 'roles'} - we’ll include them in your matches` : 'Added. We’ll include their roles in your matches as they appear',
        tone: 'good',
      }
    case 'already_tracked':
      return { text: 'We already track this company', tone: 'neutral' }
    case 'no_jobs_found':
      return { text: s.detail || 'We couldn’t find a jobs page on that site', tone: 'neutral' }
    case 'rejected':
      return { text: s.detail || 'We can’t track that site', tone: 'bad' }
    default:
      return { text: s.detail || 'We couldn’t check that one. Try again in a while', tone: 'bad' }
  }
}
