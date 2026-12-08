import { track } from '@/lib/analytics/track'
import { aiConfigured, smartModelId } from '@/lib/ai/models'
import { trackUsage } from '@/lib/ai/telemetry'
import { refreshCandidateEmbedding } from '@/lib/candidate/parse'
import { candidateCurrency, wantsOffice } from '@/lib/candidate/profile'
import { formatSalary, getRates, type Rates } from '@/lib/currency'
import { chunk, selectAll } from '@/lib/db/paginate'
import { embedFilterFor } from '@/lib/engine/embed-filter'
import { embedPending } from '@/lib/engine/embeddings'
import { extractFactsForJobs } from '@/lib/engine/facts/run'
import { ensureCompanyLogos } from '@/lib/engine/logo'
import type { Insert } from '@/lib/db/types'
import type { ServiceClient } from '@/lib/supabase/service'
import { JOB_COLUMNS, JOB_COLUMNS_PLAIN, loadFacts, prepareCandidate, withTitleProfiles, type CandidateContext } from './context'
import {
  explainJobs,
  isRetryableLlmError,
  pickJobsToExplain,
  RANK_CHUNK,
  scoreJobs,
  type JobExplanation,
  type JobScore,
  type MatchFeedback,
  type RankFacts,
  type RankJob,
} from './rank'
import { progressRecorder } from './progress-record'
import { strongBlockers } from './fit'
import { reachableFrom } from './place'
import { jobPlacesEnabled } from './places-flag'
import { applyTimezoneScore, avoidedIndustries, dedupeJobs, dedupeKey, heuristicExplanation, passesHardFilters, scopeRegionsFor, withFacts, applyYearsScore, locationBlockers, maxYearsFor, type MatchableJob, type Verdict } from './score'

/** How many nearest jobs the database returns. The rules then trim these, so it is several times what is kept. */
const POOL = 300
/** What to ask for if the full pool times out. */
const POOL_FALLBACK = 120
/** Most jobs kept after the rules, and every one of them is judged by the model. */
const SHORTLIST = 80
/**
 * Postings read per run (best matches first). Nothing reads postings ahead of time, so this is the whole cost of reading
 * them. Each is read once and kept, so later runs find them done. A survivor beyond this is not read: it passes the rules
 * as unknown and the model judges it from its description alone.
 */
const READ_ON_DEMAND = 100
/** Most strong matches one run can add. A person cannot act on more, and a list that is mostly "strong" says nothing. */
export const STRONG_PER_RUN = 15
/** Most matches from one employer in one run: twenty branch listings of the same bank are one opportunity. */
export const MAX_PER_COMPANY = 3
/**
 * Jobs embedded on the spot when someone onboards or changes their profile. The scheduled embedder only embeds jobs some
 * candidate's filters let through, so a field or country nobody picked before has nothing embedded yet. This embeds the
 * newest jobs that pass this person's filters (a minute's work) so their first list is not empty; the scheduled batches
 * embed the rest, and the next scheduled match run picks those up.
 */
const CATCH_UP_EMBEDS = 300
const READ_BUDGET_MS = 90_000
/** Postings per request when loading jobs, to keep the URL short. */
const FETCH_CHUNK = 60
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
  /** Wall-clock time of the run. A Trigger run is cut off at its `maxDuration`, so this is what to watch as lists get bigger. */
  durationMs?: number
  /** Model calls made by this run (judging and explaining) and what they cost at standard rates. */
  modelCalls?: number
  costUsd?: number
}

/** What the model is told a job pays: converted into the candidate's currency, with the listed figure alongside. */
function salaryText(j: { salary_min: number | null; salary_max: number | null; salary_currency: string | null }, target: string | null, rates: Rates) {
  return formatSalary(j.salary_min, j.salary_max, j.salary_currency, target, rates)
}

export type JobRow = MatchableJob & { location_raw: string | null; description: string | null; companies: { name: string; industry?: string | null } | null }

/** A job that passed the rules, with the rule-based score that decides who is worth a model call. */
export type Candidate = { job: JobRow; heuristic: ReturnType<typeof heuristicExplanation>; /** Nobody has read this posting, so nothing it says (years, skills, credentials) was checked. */ unread: boolean }

/** Runs matching and reports how long it took and what the model calls cost, so a slow or dear run shows up in the logs. */
export async function matchCandidate(db: ServiceClient, candidateId: string, options: MatchOptions): Promise<MatchResult> {
  const started = Date.now()
  const used = trackUsage(smartModelId())
  const result = await runMatch(db, candidateId, options)
  const { calls, costUsd } = used()
  return { ...result, durationMs: Date.now() - started, modelCalls: calls, costUsd }
}

async function runMatch(db: ServiceClient, candidateId: string, options: MatchOptions): Promise<MatchResult> {
  const { data: c, error } = await db
    .from('candidates')
    .select('id, user_id, parsed_profile, preferences, embedding, last_matched_at, onboarding_completed_at')
    .eq('id', candidateId)
    .single()
  if (error || !c) throw new Error(`Candidate ${candidateId} not found: ${error?.message}`)
  const result: MatchResult = { candidateId, shortlisted: 0, ranked: 0, explained: 0, inserted: 0, strong: 0, stretch: 0, llmFailures: 0, mode: c.embedding ? 'vector' : 'filter' }
  if (!c.onboarding_completed_at) return result
  // What the matches page narrates while someone waits for their first list. Nightly runs have nobody watching.
  const record = progressRecorder(db, candidateId, options.reason !== 'nightly')
  record({ stage: 'profile' })
  // Target and past titles the rules cannot place (another language, an unusual title) are read by the model once.
  const ctx = await prepareCandidate(db, c, { label: true })
  if (!ctx) return result
  const { profile, prefs, matchPrefs } = ctx
  record({ stage: 'search' })
  if (options.reason !== 'nightly' && aiConfigured()) {
    await embedPending(db, CATCH_UP_EMBEDS, { filters: [embedFilterFor(c, ctx)] }).catch((err) => {
      console.error('catch-up embedding failed; matching with what is embedded', { candidateId, err })
      return 0
    })
  }
  const rates = await getRates()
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

  // When a saved profile clears the unseen matches to score them again, a role that comes back is the same role: it keeps
  // when it was first matched and whether they had looked at it. Otherwise every profile save made all of them "new"
  // again, and the next match email announced the same roles a second time.
  const returning = new Map<string, { created_at: string; shown_at: string | null }>()
  if (options.reason === 'profile') {
    const old = await selectAll<{ created_at: string; shown_at: string | null; jobs: unknown }>(
      (from, to) => db.from('matches').select('created_at, shown_at, jobs(company_id, title)').eq('candidate_id', candidateId).eq('state', 'new').range(from, to),
      20_000,
    )
    for (const m of old) {
      const j = (Array.isArray(m.jobs) ? m.jobs[0] : m.jobs) as { company_id: string; title: string } | null | undefined
      if (j) returning.set(dedupeKey(j), { created_at: m.created_at, shown_at: m.shown_at })
    }
    const { error: delError } = await db.from('matches').delete().eq('candidate_id', candidateId).eq('state', 'new')
    if (delError) throw delError
  }

  // Nightly runs only consider jobs that appeared since the last run (with a day of overlap for safety).
  const since = options.reason === 'nightly' && c.last_matched_at ? new Date(new Date(c.last_matched_at).getTime() - 864e5).toISOString() : null

  const loaded = await loadPool(db, { id: candidateId, embedding: c.embedding }, ctx, since)
  result.mode = loaded.mode

  // The same posting listed once per city or code is one job, and so is one they already have a match for.
  const have = await selectAll<{ jobs: unknown }>((from, to) => db.from('matches').select('jobs(company_id, title)').eq('candidate_id', candidateId).range(from, to), 20_000)
  const haveKeys = new Set(
    have.flatMap((m) => {
      const j = (Array.isArray(m.jobs) ? m.jobs[0] : m.jobs) as { company_id: string; title: string } | null | undefined
      return j ? [dedupeKey(j)] : []
    }),
  )
  record({ stage: unreadFor(loaded.pool, ctx, rates, loaded.similarity).length && aiConfigured() ? 'read' : 'rules' })
  const { candidates } = await shortlistPool(db, ctx, rates, loaded.pool, loaded.similarity, { haveKeys, limit: SHORTLIST, onRules: () => record({ stage: 'rules' }) })
  result.shortlisted = candidates.length
  if (!candidates.length) {
    await db.from('candidates').update({ last_matched_at: new Date().toISOString() }).eq('id', candidateId)
    record({ stage: 'done' })
    await record.flush()
    return result
  }

  record({ stage: 'rank' })

  // Heuristic order only decides who is worth a model call. Scores for the whole set land before anyone sees a
  // list, so the first cards are the strongest matches, not the first chunk the model happened to finish.
  const feedback = aiConfigured() ? await loadFeedback(db, candidateId) : undefined
  const scored = await scoreShortlist(ctx, candidates, rates, currency, feedback)
  result.llmFailures = scored.llmFailures
  const { ranked, input } = scored
  const decided = decide(ctx, candidates, ranked)
  // Explain the ones that really are strong, with the verdict they ended up with.
  const finalScores = new Map(decided.flatMap((d) => (d.llm ? [[d.job.id, { score: d.score, verdict: d.verdict }] as const] : [])))
  const explanations = new Map<string, JobExplanation>()
  if (input.length) {
    const toExplain = pickJobsToExplain(input, finalScores)
    record({ stage: 'write' })
    if (toExplain.length) {
      try {
        for (const [id, e] of await explainJobs(profile, matchPrefs, toExplain, feedback)) explanations.set(id, e)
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

  const rows: Insert<'matches'>[] = decided.map(({ job, heuristic, llm, score, verdict, blockers }) => {
    const explained = explanations.get(job.id)
    const sim = loaded.similarity.get(job.id) ?? null
    if (verdict === 'strong') result.strong += 1
    if (verdict === 'stretch') result.stretch += 1
    return {
      candidate_id: candidateId,
      job_id: job.id,
      ...returning.get(dedupeKey(job)),
      score: Math.max(0, Math.min(100, score)),
      verdict,
      explanation: withReasons(llm && explained ? { ...explained, similarity: sim } : heuristic.explanation, verdict, blockers),
      model: llm ? smartModelId() : 'heuristic',
    }
  })
  const { error: insError, count } = await db
    .from('matches')
    .upsert(rows, { onConflict: 'candidate_id,job_id', ignoreDuplicates: true, count: 'exact' })
  if (insError) throw insError
  result.inserted = count ?? rows.length
  await db.from('candidates').update({ last_matched_at: new Date().toISOString() }).eq('id', candidateId)
  // A matched job should show its company's logo, so look up any that are still missing now (bounded, best-effort) instead of waiting for the nightly backfill.
  if (result.inserted > 0) await ensureCompanyLogos(db, candidates.map(({ job }) => job.company_id))
  record({ stage: 'done' })
  await record.flush()
  if (result.inserted > 0) {
    await track(db, {
      name: 'jobs_matched',
      userId: c.user_id,
      properties: { inserted: result.inserted, strong: result.strong, stretch: result.stretch, reason: options.reason },
    })
  }
  return result
}

// ---- the stages, shared with the preview used to compare versions of the rules --------------------------------------

/**
 * The jobs nearest this candidate that the database lets through, with how near each is. Without an embedding (or when
 * the vector search fails) it falls back to structured filters plus recency.
 */
export async function loadPool(
  db: ServiceClient,
  c: { id: string; embedding: unknown },
  ctx: CandidateContext,
  since: string | null,
): Promise<{ pool: JobRow[]; similarity: Map<string, number>; mode: 'vector' | 'filter' }> {
  const { matchPrefs: prefs, families, seniorities, who } = ctx
  let similarity = new Map<string, number>()
  let jobs: JobRow[] = []
  let usedVector = false
  if (c.embedding) {
    // A big pool is best but a restrictive profile can make the vector search slow enough to time out, so ask for less
    // before giving up on the index.
    const officeRegion =
      jobPlacesEnabled() && who.relocation === 'no' && wantsOffice(prefs) && who.homeCountry && who.homePlaces?.length
        ? { country: who.homeCountry, places: [...reachableFrom(who.homePlaces)] }
        : null
    let shortlist: Array<{ job_id: string; similarity: number }> | null = null
    let slError: { message: string } | null = null
    for (const limit of [POOL, POOL_FALLBACK, SHORTLIST]) {
      const res = await db.rpc('shortlist_jobs', {
        p_candidate_id: c.id,
        p_limit: limit,
        p_regions: prefs.regions,
        p_workplaces: prefs.workplaces,
        p_seniorities: seniorities.length ? seniorities : undefined,
        p_role_families: families.length ? families : undefined,
        p_employment_types: prefs.employmentTypes.length ? prefs.employmentTypes : undefined,
        p_max_years: who.yearsExperience != null ? maxYearsFor(who.yearsExperience, prefs.strictness) : undefined,
        // By country inside the shortlist, so a candidate in Singapore isn't shortlisted against every job in the rest of the world.
        p_countries: prefs.workCountries.length ? prefs.workCountries : undefined,
        p_scope_regions: prefs.workCountries.length ? scopeRegionsFor(prefs.workCountries) : undefined,
        // Postings that require a language the candidate never listed are left out here too, so they don't take shortlist slots.
        p_languages: who.languages.length ? [...new Set([...who.languages, 'english'])] : undefined,
        p_since: since ?? undefined,
        p_exclude_industries: avoidedIndustries(prefs.avoid).length ? avoidedIndustries(prefs.avoid) : undefined,
        // Someone who would stay in their region is only shown office jobs there, so the search does not spend its pool on the rest of the country.
        ...(officeRegion ? { p_office_country: officeRegion.country, p_office_places: officeRegion.places } : {}),
      })
      shortlist = res.data
      slError = res.error
      if (!res.error) break
      console.error('shortlist_jobs failed; retrying with a smaller pool', { candidateId: c.id, limit, error: res.error.message })
    }
    if (slError) {
      // A timeout or a missing RPC argument used to abort the whole run, so last_matched_at stayed null and
      // the matches page never left "Finding your matches". Filter mode still applies the same hard rules.
      console.error('shortlist_jobs failed; scoring without the vector index', { candidateId: c.id, error: slError.message })
    } else {
      usedVector = true
      similarity = new Map((shortlist ?? []).map((s) => [s.job_id, s.similarity]))
      jobs = await fetchJobsById(db, [...similarity.keys()])
    }
  }
  if (!usedVector) {
    // No embeddings, or the vector shortlist failed: structured filters plus recency.
    const seen = new Set(
      (await selectAll<{ job_id: string }>((from, to) => db.from('matches').select('job_id').eq('candidate_id', c.id).range(from, to), 20_000)).map((m) => m.job_id),
    )
    jobs = (
      await fetchJobs((columns) => {
        let q = db.from('jobs').select(columns).eq('status', 'active').eq('in_region', true).overlaps('regions', prefs.regions)
        if (families.length) q = q.in('role_family', [...families, 'other'])
        if (since) q = q.gte('first_seen_at', since)
        return q.order('first_seen_at', { ascending: false }).limit(600)
      })
    ).filter((j) => !seen.has(j.id))
  }
  return { pool: jobs, similarity, mode: usedVector ? 'vector' : 'filter' }
}

/** Survivors of the first pass (what is already known about each posting) that nobody has read yet, best matches first. */
function unreadFor(pool: JobRow[], ctx: CandidateContext, rates: Rates, similarity: Map<string, number>): JobRow[] {
  const passes = (j: JobRow) => passesHardFilters(j, ctx.matchPrefs, rates, ctx.who)
  return pool
    .map((j) => withFacts(j))
    .filter((j) => !j.job_facts && passes(j))
    .sort((a, b) => (similarity.get(b.id) ?? 0) - (similarity.get(a.id) ?? 0))
    .slice(0, READ_ON_DEMAND)
}

/**
 * Applies the rules to the pool, then reads the postings nobody has read yet among the ones about to be shortlisted
 * (language, visa, level, years, credential and dealbreaker rules can only act on a posting once read) and applies the
 * rules again, keeping the `limit` best by the rule-based score. What is still unread afterwards is marked, because
 * nothing it asks for was checked.
 */
export async function shortlistPool(
  db: ServiceClient,
  ctx: CandidateContext,
  rates: Rates,
  jobs: JobRow[],
  similarity: Map<string, number>,
  options: { haveKeys: Set<string>; limit: number; onRules?: () => void },
): Promise<{ candidates: Candidate[]; read: number }> {
  const { profile, matchPrefs, who } = ctx
  // What the model made of the titles the rules cannot place: a cache lookup only, never a model call per job.
  const pool = await withTitleProfiles(db, jobs)
  const passes = (j: JobRow) => passesHardFilters(j, matchPrefs, rates, who)
  const survive = () => {
    const survivors = pool.map((j) => withFacts(j)).filter(passes).filter((j) => !options.haveKeys.has(dedupeKey(j)))
    return dedupeJobs(survivors, (a, b) => (similarity.get(a.id) ?? 0) - (similarity.get(b.id) ?? 0))
      .map((j): Candidate => ({ job: j as JobRow, heuristic: heuristicExplanation(j, profile, matchPrefs, similarity.get(j.id) ?? null, who), unread: !j.job_facts }))
      .sort((a, b) => b.heuristic.score - a.heuristic.score)
  }

  let ranked = survive()
  options.onRules?.()
  // Read the unread ones in the stretch of the list that is about to be shown (plus some, as reading removes a few).
  const window = Number.isFinite(options.limit) ? options.limit + 20 : Infinity
  const unread = ranked.slice(0, window).filter((c) => c.unread).slice(0, READ_ON_DEMAND).map((c) => c.job)
  if (unread.length && aiConfigured()) {
    try {
      await extractFactsForJobs(
        db,
        unread.map((j) => ({ id: j.id, title: j.title, description: j.description, location_raw: j.location_raw, company: j.companies?.name ?? null })),
        { concurrency: 12, deadlineMs: READ_BUDGET_MS },
      )
      const facts = await loadFacts(db, unread.map((j) => j.id))
      for (const j of pool) if (facts.has(j.id)) j.job_facts = facts.get(j.id)
      ranked = survive()
    } catch (err) {
      console.error('reading postings on demand failed; matching without them', err)
    }
  }
  return { candidates: ranked.slice(0, options.limit), read: unread.length }
}

/**
 * The model's score and verdict for each job (the cheap first pass), with the timezone penalty applied. Jobs it skips
 * or garbles are missing from `ranked` and keep their rule-based score.
 */
export async function scoreShortlist(
  ctx: CandidateContext,
  candidates: Candidate[],
  rates: Rates,
  currency: string | null,
  feedback: MatchFeedback | undefined,
): Promise<{ ranked: Map<string, JobScore>; input: RankJob[]; llmFailures: number }> {
  const { profile, matchPrefs, who } = ctx
  const toRank = aiConfigured() ? candidates : []
  const input: RankJob[] = toRank.map(({ job }) => ({
    id: job.id,
    title: job.title,
    company: job.companies?.name ?? 'Unknown company',
    location: job.location_raw,
    seniority: job.seniority,
    employmentType: job.employment_type,
    salary: salaryText(job, currency, rates),
    description: job.description,
    facts: rankFacts(job.job_facts),
  }))
  const ranked = new Map<string, JobScore>()
  let llmFailures = 0
  if (input.length) {
    const scored = await Promise.allSettled(chunk(input, RANK_CHUNK).map((part) => scoreJobs(profile, matchPrefs, part, feedback)))
    for (const part of scored) {
      if (part.status === 'fulfilled') {
        for (const [id, s] of part.value) ranked.set(id, s)
        continue
      }
      llmFailures += 1
      // Provider outages should retry the whole task; anything else degrades to heuristic scores.
      if (isRetryableLlmError(part.reason) && llmFailures >= 2) throw part.reason
    }
    for (const { job } of candidates) {
      const s = ranked.get(job.id)
      if (s) ranked.set(job.id, applyYearsScore(applyTimezoneScore(s, job, who), job, who))
    }
  }
  return { ranked, input, llmFailures }
}

function rankFacts(f: JobRow['job_facts']): RankFacts | null {
  if (!f) return null
  return {
    yearsMin: f.years_min ?? null,
    yearsMax: (f as { years_max?: number | null }).years_max ?? null,
    requiredSkills: f.required_skills ?? [],
    niceSkills: f.nice_skills ?? [],
    education: f.education ?? null,
    managesPeople: f.manages_people ?? null,
    clearance: f.clearance ?? null,
    travel: f.travel ?? null,
    onCall: f.on_call ?? null,
    summary: f.summary ?? null,
  }
}

/** A job held at "stretch" says why, so the list explains itself: "asks 6+ years", "team hours are about 8 hours from yours". */
function withReasons<E extends { stretches?: string[] }>(explanation: E, verdict: Verdict, blockers: string[] | undefined): E {
  if (verdict !== 'stretch' || !blockers?.length) return explanation
  const have = explanation.stretches ?? []
  const added = blockers.map((b) => b.charAt(0).toUpperCase() + b.slice(1)).filter((b) => !have.some((h) => h.toLowerCase() === b.toLowerCase()))
  return { ...explanation, stretches: [...added, ...have].slice(0, 4) }
}

export interface Decision extends Candidate {
  llm: JobScore | undefined
  score: number
  verdict: Verdict
  /** Why a job the model liked is not "strong" here, when that is the case. */
  held?: string
  /** What the posting asks for, or where it is, that is the reason, written for the person to read. Shown on the match. */
  blockers?: string[]
}

/**
 * What each shortlisted job finally gets: the model's score and verdict, or the rule-based ones where it gave none.
 * "Strong" is the claim this product makes, so it is held to more than the model's say-so. A job stays strong only when
 * the model judged it, with the posting read, and nothing the posting asks for is missing from the resume; a run adds
 * only so many, and no more than a few from one employer.
 */
export function decide(
  ctx: CandidateContext,
  candidates: Candidate[],
  ranked: Map<string, JobScore>,
  options: { strongCap?: number; perCompany?: number } = {},
): Decision[] {
  const strongCap = options.strongCap ?? STRONG_PER_RUN
  const perCompany = options.perCompany ?? MAX_PER_COMPANY
  const out: Decision[] = candidates.map((c) => {
    const llm = ranked.get(c.job.id)
    const pick = llm ?? c.heuristic
    const d: Decision = { ...c, llm, score: pick.score, verdict: pick.verdict }
    if (d.verdict !== 'strong') return d
    const blockers = llm && !c.unread && !ctx.thin ? [...strongBlockers(c.job, ctx.who), ...locationBlockers(c.job, ctx.who)] : []
    const why = !llm ? 'not judged by the model' : c.unread ? 'posting not read' : ctx.thin ? 'too little on the profile' : blockers[0]
    return why ? { ...d, score: Math.min(d.score, 69), verdict: 'stretch', held: why, blockers } : d
  })
  // Per employer: the best few only. The rest are the same opportunity again.
  const seen = new Map<string, number>()
  for (const d of [...out].sort((a, b) => b.score - a.score)) {
    if (d.verdict === 'skip') continue
    const n = (seen.get(d.job.company_id) ?? 0) + 1
    seen.set(d.job.company_id, n)
    if (n > perCompany) {
      d.verdict = 'skip'
      d.held = 'more than a few from one employer'
    }
  }
  const strong = out.filter((d) => d.verdict === 'strong').sort((a, b) => b.score - a.score || a.job.id.localeCompare(b.job.id))
  for (const d of strong.slice(strongCap)) {
    d.verdict = 'stretch'
    d.score = Math.min(d.score, 69)
    d.held = 'beyond the strongest few for this run'
  }
  return out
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

export async function fetchJobsById(db: ServiceClient, ids: string[]): Promise<JobRow[]> {
  const parts = await Promise.all(chunk(ids, FETCH_CHUNK).map((part) => fetchJobs((columns) => db.from('jobs').select(columns).in('id', part))))
  return parts.flat()
}

/** Titles of roles they saved, applied to or dismissed before, newest first. A light taste signal for the ranker. */
export async function loadFeedback(db: ServiceClient, candidateId: string): Promise<MatchFeedback | undefined> {
  const { data } = await db
    .from('matches')
    .select('state, jobs(title)')
    .eq('candidate_id', candidateId)
    .in('state', ['saved', 'applied', 'dismissed'])
    .order('created_at', { ascending: false })
    .limit(60)
  const titleOf = (m: { jobs: unknown }) => ((Array.isArray(m.jobs) ? m.jobs[0] : m.jobs) as { title?: string } | null)?.title?.slice(0, 80)
  const rows = (data ?? []) as Array<{ state: string; jobs: unknown }>
  const pick = (states: string[]) => [...new Set(rows.filter((m) => states.includes(m.state)).map(titleOf).filter((t): t is string => !!t))].slice(0, 8)
  const feedback = { liked: pick(['saved', 'applied']), passed: pick(['dismissed']) }
  return feedback.liked.length || feedback.passed.length ? feedback : undefined
}
