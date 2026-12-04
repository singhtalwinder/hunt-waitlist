/**
 * Removes "For you" matches that no longer pass the rules: they were made when the rules were looser (or the profile
 * said something else), and they stay until the next profile save. Only matches nobody has acted on (state `new`) are
 * touched; saved, applied and dismissed ones are never removed. Also keeps one of each repeated posting.
 */
import { getRates } from '@/lib/currency'
import { chunk, selectAll } from '@/lib/db/paginate'
import type { ServiceClient } from '@/lib/supabase/service'
import { JOB_COLUMNS, prepareCandidate, withTitleProfiles } from './context'
import { dedupeKey, passesHardFilters, withFacts, type MatchableJob } from './score'

export interface SweepResult {
  candidateId: string
  checked: number
  failing: number
  repeated: number
  removed: number
  sample: string[]
}

type Row = { id: string; score: number; jobs: (MatchableJob & { companies?: { industry?: string | null } | null }) | null }

export async function sweepStaleMatches(db: ServiceClient, candidateId: string, options: { apply: boolean }): Promise<SweepResult> {
  const result: SweepResult = { candidateId, checked: 0, failing: 0, repeated: 0, removed: 0, sample: [] }
  const { data: c } = await db.from('candidates').select('parsed_profile, preferences, onboarding_completed_at').eq('id', candidateId).single()
  if (!c?.onboarding_completed_at) return result
  const ctx = await prepareCandidate(db, c, { label: false })
  if (!ctx) return result
  const rates = await getRates()

  const rows = await selectAll<Row>(
    (from, to) =>
      db
        .from('matches')
        .select(`id, score, jobs(${JOB_COLUMNS})`)
        .eq('candidate_id', candidateId)
        .eq('state', 'new')
        .neq('verdict', 'skip')
        .order('score', { ascending: false })
        .order('id')
        .range(from, to) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
    20_000,
  )
  result.checked = rows.length
  const live = rows.filter((r): r is Row & { jobs: NonNullable<Row['jobs']> } => !!r.jobs)
  const jobs = await withTitleProfiles(
    db,
    live.map((r) => {
      const j = r.jobs as MatchableJob & { job_facts?: unknown; companies?: { industry?: string | null } | null }
      const facts = Array.isArray(j.job_facts) ? j.job_facts[0] ?? null : j.job_facts
      return { ...j, job_facts: facts as MatchableJob['job_facts'], industry: j.industry ?? j.companies?.industry ?? null }
    }),
  )

  const remove: string[] = []
  const kept = new Set<string>()
  live.forEach((row, i) => {
    const job = withFacts(jobs[i])
    if (!passesHardFilters(job, ctx.matchPrefs, rates, ctx.who)) {
      result.failing += 1
      remove.push(row.id)
      if (result.sample.length < 8) result.sample.push(job.title)
      return
    }
    // Rows come best score first, so the first of a repeated posting is the one to keep.
    const key = dedupeKey(job)
    if (kept.has(key)) {
      result.repeated += 1
      remove.push(row.id)
      return
    }
    kept.add(key)
  })

  if (options.apply) {
    for (const part of chunk(remove, 100)) {
      const { error } = await db.from('matches').delete().in('id', part).eq('state', 'new')
      if (error) throw error
    }
    result.removed = remove.length
  }
  return result
}
