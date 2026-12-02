import { track } from '@/lib/analytics/track'
import { aiConfigured, smartModelId } from '@/lib/ai/models'
import { candidateCurrency, readPreferences, readProfile } from '@/lib/candidate/profile'
import { formatSalary, getRates, type Rates } from '@/lib/currency'
import { selectAll } from '@/lib/db/paginate'
import type { Insert } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { RANK_CHUNK, rankJobs, type RankJob } from './rank'
import { heuristicExplanation, passesHardFilters, type MatchableJob } from './score'

const SHORTLIST = 80
const MAX_RANKED = 30
const JOB_COLUMNS =
  'id, title, company_id, role_family, seniority, skills, regions, countries, remote_scope, workplace, employment_type, salary_min, salary_max, salary_currency, location_raw, description, companies(name)'

export interface MatchOptions {
  /** 'profile' replaces every match still in "For you" (the old ones were scored against a stale profile). Saved, applied and dismissed ones stay. */
  reason: 'onboarding' | 'profile' | 'nightly' | 'manual'
}

export interface MatchResult {
  candidateId: string
  shortlisted: number
  ranked: number
  inserted: number
  strong: number
  stretch: number
  llmFailures: number
  mode: 'vector' | 'filter'
}

/** What the model is told a job pays: converted into the candidate's currency, with the listed figure alongside. */
function salaryText(j: { salary_min: number | null; salary_max: number | null; salary_currency: string | null }, target: string | null, rates: Rates) {
  return formatSalary(j.salary_min, j.salary_max, j.salary_currency, target, rates)
}

type JobRow = MatchableJob & { location_raw: string | null; description: string | null; companies: { name: string } | null }

export async function matchCandidate(db: ServiceClient, candidateId: string, options: MatchOptions): Promise<MatchResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, parsed_profile, preferences, embedding, last_matched_at, onboarding_completed_at')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  const profile = readProfile(c.parsed_profile)
  const result: MatchResult = { candidateId, shortlisted: 0, ranked: 0, inserted: 0, strong: 0, stretch: 0, llmFailures: 0, mode: c.embedding ? 'vector' : 'filter' }
  if (!profile || !c.onboarding_completed_at) return result
  const prefs = readPreferences(c.preferences, profile)
  const rates = await getRates()
  const currency = candidateCurrency(prefs)

  if (options.reason === 'profile') {
    const { error: delError } = await db.from('matches').delete().eq('candidate_id', candidateId).eq('state', 'new')
    if (delError) throw delError
  }

  // Nightly runs only consider jobs that appeared since the last run (with a day of overlap for safety).
  const since = options.reason === 'nightly' && c.last_matched_at ? new Date(new Date(c.last_matched_at).getTime() - 864e5).toISOString() : null

  let similarity = new Map<string, number>()
  let jobs: JobRow[] = []
  if (c.embedding) {
    const { data: shortlist, error: slError } = await db.rpc('shortlist_jobs', {
      p_candidate_id: candidateId,
      p_limit: SHORTLIST,
      p_regions: prefs.regions,
      p_workplaces: prefs.workplaces,
      p_seniorities: prefs.seniorities.length ? prefs.seniorities : undefined,
      p_since: since ?? undefined,
    })
    if (slError) throw slError
    similarity = new Map((shortlist ?? []).map((s) => [s.job_id, s.similarity]))
    if (similarity.size) {
      const { data, error: jobsError } = await db.from('jobs').select(JOB_COLUMNS).in('id', [...similarity.keys()])
      if (jobsError) throw jobsError
      jobs = (data ?? []) as unknown as JobRow[]
    }
  } else {
    // No embeddings (AI not configured or not yet run): structured filters plus recency.
    const seen = new Set(
      (await selectAll<{ job_id: string }>((from, to) => db.from('matches').select('job_id').eq('candidate_id', candidateId).range(from, to), 20_000)).map((m) => m.job_id),
    )
    let q = db.from('jobs').select(JOB_COLUMNS).eq('status', 'active').eq('in_region', true).overlaps('regions', prefs.regions)
    if (prefs.roleFamilies.length) q = q.in('role_family', prefs.roleFamilies)
    if (since) q = q.gte('first_seen_at', since)
    const { data, error: jobsError } = await q.order('first_seen_at', { ascending: false }).limit(600)
    if (jobsError) throw jobsError
    jobs = ((data ?? []) as unknown as JobRow[]).filter((j) => !seen.has(j.id))
  }

  const candidates = jobs
    .filter((j) => passesHardFilters(j, prefs, rates))
    .map((j) => ({ job: j, heuristic: heuristicExplanation(j, profile, prefs, similarity.get(j.id) ?? null) }))
    .sort((a, b) => b.heuristic.score - a.heuristic.score)
    .slice(0, SHORTLIST)
  result.shortlisted = candidates.length
  if (!candidates.length) {
    await db.from('candidates').update({ last_matched_at: new Date().toISOString() }).eq('id', candidateId)
    return result
  }

  // Only the most promising go to the model; the rest keep their heuristic score so nothing is lost.
  const toRank = aiConfigured() ? candidates.slice(0, MAX_RANKED) : []
  const ranked = new Map<string, Awaited<ReturnType<typeof rankJobs>> extends Map<string, infer V> ? V : never>()
  for (let i = 0; i < toRank.length; i += RANK_CHUNK) {
    const chunk = toRank.slice(i, i + RANK_CHUNK)
    const input: RankJob[] = chunk.map(({ job }) => ({
      id: job.id,
      title: job.title,
      company: job.companies?.name ?? 'Unknown company',
      location: job.location_raw,
      seniority: job.seniority,
      employmentType: job.employment_type,
      salary: salaryText(job, currency, rates),
      description: job.description,
    }))
    try {
      for (const [id, r] of await rankJobs(profile, prefs, input)) ranked.set(id, r)
    } catch (err) {
      result.llmFailures += 1
      // Provider outages should retry the whole task; anything else degrades to heuristic scores.
      if (err instanceof Error && /rate|quota|429|5\d\d|timeout|ECONN|fetch failed/i.test(err.message) && result.llmFailures >= 2) throw err
    }
  }
  result.ranked = ranked.size

  // They may have saved again while this ran (it takes a while). Those results are for a profile that no longer
  // exists, and the newer save started its own run, so drop these instead of mixing them in.
  const { data: now } = await db.from('candidates').select('parsed_profile, preferences').eq('id', candidateId).single()
  if (!now || JSON.stringify([now.parsed_profile, now.preferences]) !== JSON.stringify([c.parsed_profile, c.preferences])) return result

  const model = smartModelId()
  const rows: Insert<'matches'>[] = candidates.map(({ job, heuristic }) => {
    const llm = ranked.get(job.id)
    const sim = similarity.get(job.id) ?? null
    const pick = llm ? { score: llm.score, verdict: llm.verdict, explanation: { ...llm.explanation, similarity: sim } } : heuristic
    if (pick.verdict === 'strong') result.strong += 1
    if (pick.verdict === 'stretch') result.stretch += 1
    return {
      candidate_id: candidateId,
      job_id: job.id,
      score: Math.max(0, Math.min(100, pick.score)),
      verdict: pick.verdict,
      explanation: pick.explanation,
      model: llm ? model : 'heuristic',
    }
  })
  const { error: insError, count } = await db
    .from('matches')
    .upsert(rows, { onConflict: 'candidate_id,job_id', ignoreDuplicates: true, count: 'exact' })
  if (insError) throw insError
  result.inserted = count ?? rows.length
  await db.from('candidates').update({ last_matched_at: new Date().toISOString() }).eq('id', candidateId)
  if (result.inserted > 0) {
    await track(db, {
      name: 'jobs_matched',
      userId: c.user_id,
      properties: { inserted: result.inserted, strong: result.strong, stretch: result.stretch, reason: options.reason },
    })
  }
  return result
}
