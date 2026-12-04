import { track } from '@/lib/analytics/track'
import { aiConfigured, fastModelId, smartModelId } from '@/lib/ai/models'
import { refreshCandidateEmbedding } from '@/lib/candidate/parse'
import { candidateCurrency, candidateTitles, readPreferences, readProfile, wantedRoleFamilies, wantedSeniorities } from '@/lib/candidate/profile'
import { formatSalary, getRates, type Rates } from '@/lib/currency'
import { chunk, selectAll } from '@/lib/db/paginate'
import { profileFromTitle, titleKey, type TitleProfile } from '@/lib/engine/title-profile'
import { resolveTitleProfiles } from '@/lib/engine/titles/label'
import type { Insert } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import {
  explainJobs,
  isRetryableLlmError,
  pickJobsToExplain,
  RANK_CHUNK,
  scoreJobs,
  type JobExplanation,
  type JobScore,
  type RankJob,
} from './rank'
import { heuristicExplanation, passesHardFilters, scopeRegionsFor, withFacts, YEARS_SLACK, type MatchableJob } from './score'
import { candidateSignals } from './signals'

const SHORTLIST = 80
const MAX_RANKED = 30
const JOB_COLUMNS_PLAIN =
  'id, title, company_id, role_family, seniority, skills, regions, countries, remote_scope, workplace, employment_type, salary_min, salary_max, salary_currency, location_raw, description, companies(name, industry)'
const JOB_COLUMNS = `${JOB_COLUMNS_PLAIN}, job_facts(languages, timezone_limit, visa_sponsorship, role_family, seniority, years_min, required_skills, clearance, travel, on_call, manages_people, confidence)`

export interface MatchOptions {
  /** 'profile' replaces every match still in "For you" (the old ones were scored against a stale profile). Saved, applied and dismissed ones stay. */
  reason: 'onboarding' | 'profile' | 'nightly' | 'manual'
}

export interface MatchResult {
  candidateId: string
  shortlisted: number
  ranked: number
  explained: number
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

type JobRow = MatchableJob & { location_raw: string | null; description: string | null; companies: { name: string; industry?: string | null } | null }

export async function matchCandidate(db: ServiceClient, candidateId: string, options: MatchOptions): Promise<MatchResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, parsed_profile, preferences, embedding, last_matched_at, onboarding_completed_at')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  const profile = readProfile(c.parsed_profile)
  const result: MatchResult = { candidateId, shortlisted: 0, ranked: 0, explained: 0, inserted: 0, strong: 0, stretch: 0, llmFailures: 0, mode: c.embedding ? 'vector' : 'filter' }
  if (!profile || !c.onboarding_completed_at) return result
  const prefs = readPreferences(c.preferences, profile)
  // The titles they aim for and their latest roles, read by rules and, for the ones the rules cannot place (another
  // language, an unusual title), by the model once. A failure just leaves those titles unread.
  const titleReadings = await resolveTitleProfiles(db, candidateTitles(profile, prefs), { label: aiConfigured() }).catch(() => new Map<string, TitleProfile>())
  const families = wantedRoleFamilies(profile, prefs, titleReadings)
  const targetProfiles = prefs.targetRoles.map((t) => titleReadings.get(titleKey(t)) ?? profileFromTitle(t))
  const seniorities = wantedSeniorities(prefs)
  const matchPrefs = { ...prefs, roleFamilies: families, seniorities }
  const rates = await getRates()
  const who = candidateSignals({
    languages: profile.languages,
    homeCountry: prefs.homeCountry,
    sponsorship: prefs.sponsorship,
    yearsExperience: profile.yearsExperience,
    skills: profile.skills,
    families,
    targetProfiles,
  })
  const currency = candidateCurrency(prefs)

  // Embed here, on the worker, so the Next.js request only has to enqueue. First-run matching used to embed in
  // `after()` before triggering, and a timeout there meant the run never started — the page spun, retry did the
  // same thing, and matches only appeared later on the scheduled pass that emails use.
  if (options.reason !== 'nightly' || !c.embedding) {
    const embedded = await refreshCandidateEmbedding(db, candidateId).catch((err) => {
      console.error('embed candidate failed', { candidateId, err })
      return false
    })
    if (embedded) {
      const { data: again } = await db.from('candidates').select('embedding').eq('id', candidateId).single()
      c.embedding = again?.embedding ?? c.embedding
      result.mode = c.embedding ? 'vector' : 'filter'
    }
  }

  if (options.reason === 'profile') {
    const { error: delError } = await db.from('matches').delete().eq('candidate_id', candidateId).eq('state', 'new')
    if (delError) throw delError
  }

  // Nightly runs only consider jobs that appeared since the last run (with a day of overlap for safety).
  const since = options.reason === 'nightly' && c.last_matched_at ? new Date(new Date(c.last_matched_at).getTime() - 864e5).toISOString() : null

  let similarity = new Map<string, number>()
  let jobs: JobRow[] = []
  let usedVector = false
  if (c.embedding) {
    const { data: shortlist, error: slError } = await db.rpc('shortlist_jobs', {
      p_candidate_id: candidateId,
      p_limit: SHORTLIST,
      p_regions: prefs.regions,
      p_workplaces: prefs.workplaces,
      p_seniorities: seniorities.length ? seniorities : undefined,
      p_role_families: families.length ? families : undefined,
      p_employment_types: prefs.employmentTypes.length ? prefs.employmentTypes : undefined,
      p_max_years:
        profile.yearsExperience != null ? profile.yearsExperience + (prefs.strictness === 'strict' ? 0 : YEARS_SLACK) : undefined,
      // By country inside the shortlist, so a candidate in Singapore isn't shortlisted against every job in the rest of the world.
      p_countries: prefs.workCountries.length ? prefs.workCountries : undefined,
      p_scope_regions: prefs.workCountries.length ? scopeRegionsFor(prefs.workCountries) : undefined,
      // Postings that require a language the candidate never listed are left out here too, so they don't take shortlist slots.
      p_languages: who.languages.length ? [...new Set([...who.languages, 'english'])] : undefined,
      p_since: since ?? undefined,
    })
    if (slError) {
      // A timeout or a missing RPC argument used to abort the whole run, so last_matched_at stayed null and
      // the matches page never left "Finding your matches". Filter mode still applies the same hard rules.
      console.error('shortlist_jobs failed; scoring without the vector index', { candidateId, error: slError.message })
    } else {
      usedVector = true
      similarity = new Map((shortlist ?? []).map((s) => [s.job_id, s.similarity]))
      if (similarity.size) jobs = await fetchJobs((columns) => db.from('jobs').select(columns).in('id', [...similarity.keys()]))
    }
  }
  if (!usedVector) {
    // No embeddings, or the vector shortlist failed: structured filters plus recency.
    const seen = new Set(
      (await selectAll<{ job_id: string }>((from, to) => db.from('matches').select('job_id').eq('candidate_id', candidateId).range(from, to), 20_000)).map((m) => m.job_id),
    )
    jobs = (
      await fetchJobs((columns) => {
        let q = db.from('jobs').select(columns).eq('status', 'active').eq('in_region', true).overlaps('regions', prefs.regions)
        if (families.length) q = q.in('role_family', [...families, 'other'])
        if (since) q = q.gte('first_seen_at', since)
        return q.order('first_seen_at', { ascending: false }).limit(600)
      })
    ).filter((j) => !seen.has(j.id))
    result.mode = 'filter'
  }

  // What the model made of the titles the rules cannot place: a cache lookup only, never a model call per job.
  const jobReadings = await resolveTitleProfiles(db, jobs.map((j) => j.title), { label: false }).catch(() => new Map<string, TitleProfile>())
  const candidates = jobs
    .map((j) => ({ ...j, title_profile: jobReadings.get(titleKey(j.title)) ?? null }))
    .map((j) => withFacts(j))
    .filter((j) => passesHardFilters(j, matchPrefs, rates, who))
    .map((j) => ({ job: j, heuristic: heuristicExplanation(j, profile, matchPrefs, similarity.get(j.id) ?? null) }))
    .sort((a, b) => b.heuristic.score - a.heuristic.score)
    .slice(0, SHORTLIST)
  result.shortlisted = candidates.length
  if (!candidates.length) {
    await db.from('candidates').update({ last_matched_at: new Date().toISOString() }).eq('id', candidateId)
    return result
  }

  // Heuristic order only decides who is worth a model call. Scores for the whole set land before anyone sees a
  // list, so the first cards are the strongest matches, not the first chunk the model happened to finish.
  const toRank = aiConfigured() ? candidates.slice(0, MAX_RANKED) : []
  const input: RankJob[] = toRank.map(({ job }) => ({
    id: job.id,
    title: job.title,
    company: job.companies?.name ?? 'Unknown company',
    location: job.location_raw,
    seniority: job.seniority,
    employmentType: job.employment_type,
    salary: salaryText(job, currency, rates),
    description: job.description,
  }))
  const ranked = new Map<string, JobScore>()
  const explanations = new Map<string, JobExplanation>()
  if (input.length) {
    const scored = await Promise.allSettled(chunk(input, RANK_CHUNK).map((part) => scoreJobs(profile, matchPrefs, part)))
    for (const part of scored) {
      if (part.status === 'fulfilled') {
        for (const [id, s] of part.value) ranked.set(id, s)
        continue
      }
      result.llmFailures += 1
      // Provider outages should retry the whole task; anything else degrades to heuristic scores.
      if (isRetryableLlmError(part.reason) && result.llmFailures >= 2) throw part.reason
    }
    const toExplain = pickJobsToExplain(input, ranked)
    if (toExplain.length) {
      try {
        for (const [id, e] of await explainJobs(profile, matchPrefs, toExplain)) explanations.set(id, e)
      } catch {
        result.llmFailures += 1
        // Order is already decided; missing blurbs are better than holding the list for a retry.
      }
    }
  }
  result.ranked = ranked.size
  result.explained = explanations.size

  // They may have saved again while this ran (it takes a while). Those results are for a profile that no longer
  // exists, and the newer save started its own run, so drop these instead of mixing them in.
  const { data: now } = await db.from('candidates').select('parsed_profile, preferences').eq('id', candidateId).single()
  if (!now || JSON.stringify([now.parsed_profile, now.preferences]) !== JSON.stringify([c.parsed_profile, c.preferences])) return result

  const rows: Insert<'matches'>[] = candidates.map(({ job, heuristic }) => {
    const llm = ranked.get(job.id)
    const explained = explanations.get(job.id)
    const sim = similarity.get(job.id) ?? null
    const pick = llm
      ? { score: llm.score, verdict: llm.verdict, explanation: explained ? { ...explained, similarity: sim } : heuristic.explanation }
      : heuristic
    if (pick.verdict === 'strong') result.strong += 1
    if (pick.verdict === 'stretch') result.stretch += 1
    return {
      candidate_id: candidateId,
      job_id: job.id,
      score: Math.max(0, Math.min(100, pick.score)),
      verdict: pick.verdict,
      explanation: pick.explanation,
      model: explained ? smartModelId() : llm ? fastModelId() : 'heuristic',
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

function unwrapFacts(job: JobRow): JobRow {
  const f = job.job_facts as unknown
  const facts = Array.isArray(f) ? f[0] ?? null : job.job_facts
  return { ...job, job_facts: facts, industry: job.industry ?? job.companies?.industry ?? null }
}

/** Prefers the facts join; an older database without `job_facts` still has to produce a first list. */
async function fetchJobs(run: (columns: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<JobRow[]> {
  const first = await run(JOB_COLUMNS)
  if (!first.error) return ((first.data ?? []) as JobRow[]).map(unwrapFacts)
  console.error('jobs with facts failed; loading without', first.error.message)
  const plain = await run(JOB_COLUMNS_PLAIN)
  if (plain.error) throw plain.error
  return ((plain.data ?? []) as JobRow[]).map(unwrapFacts)
}
