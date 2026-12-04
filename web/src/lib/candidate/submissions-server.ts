import 'server-only'
import { SUBMISSIONS_PER_DAY, type SubmissionView } from '@/lib/candidate/employer-submissions'
import { createServiceClient } from '@/lib/supabase/service'

/** A person's own submissions, newest first, and how many more they can add in this rolling 24 hours. */
export async function loadSubmissions(userId: string): Promise<{ submissions: SubmissionView[]; left: number; now: number }> {
  const { data, error } = await createServiceClient()
    .from('employer_submissions')
    .select('id, submitted_url, domain, company_name, status, detail, jobs_found, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20)
  // Before the migration is applied the table is missing; the page should still render.
  if (error) {
    console.error('load employer submissions failed', error.message)
    return { submissions: [], left: SUBMISSIONS_PER_DAY, now: Date.now() }
  }
  const now = Date.now()
  const dayAgo = now - 24 * 3600_000
  const used = (data ?? []).filter((s) => Date.parse(s.created_at) >= dayAgo).length
  return {
    submissions: (data ?? []).map((s) => ({
      id: s.id,
      url: s.submitted_url,
      domain: s.domain,
      companyName: s.company_name,
      status: s.status,
      detail: s.detail,
      jobsFound: s.jobs_found,
      createdAt: s.created_at,
    })),
    left: Math.max(0, SUBMISSIONS_PER_DAY - used),
    now,
  }
}
