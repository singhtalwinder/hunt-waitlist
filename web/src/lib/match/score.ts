import { convertAmount, type Rates } from '@/lib/currency'
import { isManagementLevel, type Preferences, type ResumeProfile } from '@/lib/candidate/profile'
import type { Seniority } from '@/lib/engine/classify'
import { mergeRoleFamily, mergeSeniority } from '@/lib/engine/facts/merge'
import { regionForCountry } from '@/lib/engine/location'
import { passesSignals, type CandidateSignals, type JobSignals } from './signals'

export interface MatchableJob {
  id: string
  title: string
  company_id: string
  role_family: string | null
  seniority: string | null
  skills: string[] | null
  regions: string[] | null
  remote_scope: string | null
  workplace: string | null
  /** ISO codes the listing names. Empty or missing when it names none. */
  countries?: string[] | null
  employment_type: string | null
  salary_min: number | null
  salary_max: number | null
  salary_currency: string | null
  /** What the posting's text says about languages, hours and visas (`job_facts`). Missing until the job has been read. */
  job_facts?: JobSignals | null
}

export type Verdict = 'strong' | 'stretch' | 'skip'

/** A type alias (not an interface) so it's assignable to the jsonb column type. */
export type Explanation = {
  why: string
  strengths: string[]
  stretches: string[]
  interviewLikelihood: 'low' | 'medium' | 'high'
  similarity: number | null
  source: 'llm' | 'heuristic'
}

const LADDER: Seniority[] = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal']

/**
 * Whether a job is somewhere they want to work. On-site and hybrid jobs need to be in one of the countries. Remote
 * jobs open to the whole world always pass; ones limited to a region pass when that region holds a wanted country,
 * and ones limited to specific countries when one of them is wanted. A job that doesn't say where never counts out.
 */
export function inWantedCountries(job: Pick<MatchableJob, 'workplace' | 'countries' | 'remote_scope'>, want: string[]): boolean {
  if (!want.length) return true
  const countries = job.countries ?? []
  const listed = countries.some((c) => want.includes(c))
  if (job.workplace === 'onsite' || job.workplace === 'hybrid') return !countries.length || listed
  if (!job.remote_scope || job.remote_scope === 'global') return true
  if (listed) return true
  if (job.remote_scope === 'other') return !countries.length
  // "Europe" and "EMEA" listings include the UK in practice.
  return want.some((c) => {
    const region = regionForCountry(c)
    return region === job.remote_scope || (job.remote_scope === 'eu' && region === 'uk')
  })
}

/**
 * The market regions whose region-wide remote jobs ("Remote - US", "Remote - Europe") a candidate who wants these
 * countries can take, for the SQL shortlist. 'other' is left out: a remote role scoped to the rest of the world is
 * only theirs when it names one of their countries, which the country match already covers.
 */
export function scopeRegionsFor(want: string[]): string[] {
  const out = new Set<string>()
  for (const c of want) {
    const region = regionForCountry(c)
    if (region && region !== 'other') out.add(region)
    // "Europe" and "EMEA" listings include the UK in practice.
    if (region === 'uk') out.add('eu')
  }
  return [...out]
}

/**
 * The job with its level and kind of work filled in from the posting's text where the title rules couldn't tell:
 * "other" and missing are what titles in other languages usually end up as. A low-confidence reading is ignored.
 */
export function withFacts<T extends MatchableJob>(job: T): T {
  const f = job.job_facts
  if (!f || f.confidence === 'low') return job
  const family = mergeRoleFamily(job.role_family, f.role_family ?? null)
  const seniority = mergeSeniority(job.seniority, f.seniority ?? null)
  return family === job.role_family && seniority === job.seniority ? job : { ...job, role_family: family, seniority }
}

/** Rules a job must pass before it's worth a model call. Unknown job data never excludes a job. */
export function passesHardFilters(job: MatchableJob, prefs: Preferences, rates?: Rates, who?: CandidateSignals): boolean {
  if (!passesSignals(job, who)) return false
  if (prefs.roleFamilies.length && job.role_family && job.role_family !== 'other' && !prefs.roleFamilies.includes(job.role_family as never)) return false
  // Titles only say "manager" for people managers (never "Product Manager"), so this is safe to filter on.
  if (prefs.track === 'ic' && isManagementLevel(job.seniority)) return false
  if (prefs.seniorities.length && job.seniority && !prefs.seniorities.includes(job.seniority as never)) return false
  if (job.regions?.length && job.remote_scope !== 'global' && !job.regions.some((r) => prefs.regions.includes(r as never))) return false
  if (job.workplace && job.workplace !== 'unknown' && !prefs.workplaces.includes(job.workplace as never)) return false
  if (!inWantedCountries(job, prefs.workCountries)) return false
  if (prefs.employmentTypes.length && job.employment_type) {
    const type = job.employment_type === 'temporary' ? 'contract' : job.employment_type
    if (!prefs.employmentTypes.includes(type as never)) return false
  }
  if (prefs.avoid.includes('contract') && (job.employment_type === 'contract' || job.employment_type === 'temporary')) return false
  if (prefs.minSalary && prefs.salaryCurrency && job.salary_currency) {
    // Compare in their currency; a job in a currency we have no rate for is left alone.
    const listed = job.salary_max ?? job.salary_min
    const top = listed ? convertAmount(listed, job.salary_currency, prefs.salaryCurrency, rates) : null
    if (top && top < prefs.minSalary * 0.9) return false
  }
  return true
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, '')

export function skillOverlap(jobSkills: string[] | null, candidateSkills: string[]): { shared: string[]; ratio: number } {
  if (!jobSkills?.length || !candidateSkills.length) return { shared: [], ratio: 0 }
  const mine = new Set(candidateSkills.map(norm))
  const shared = jobSkills.filter((s) => mine.has(norm(s)))
  return { shared, ratio: shared.length / Math.min(jobSkills.length, 8) }
}

function seniorityFit(jobLevel: string | null, profile: ResumeProfile, prefs: Preferences): number {
  if (!jobLevel) return 0.6
  if (prefs.seniorities.includes(jobLevel as never)) return 1
  const a = LADDER.indexOf(jobLevel as Seniority)
  const b = LADDER.indexOf(profile.seniority)
  if (a < 0 || b < 0) return jobLevel === profile.seniority ? 1 : 0.3
  return Math.max(0, 1 - Math.abs(a - b) * 0.4)
}

/**
 * Cheap, explainable score used when the model is unavailable and as a tie-breaker for which
 * shortlisted jobs are worth sending to the model at all.
 */
export function heuristicScore(job: MatchableJob, profile: ResumeProfile, prefs: Preferences, similarity: number | null) {
  const skills = skillOverlap(job.skills, profile.skills)
  const wanted = prefs.roleFamilies.length ? prefs.roleFamilies : profile.roleFamilies
  const family = !job.role_family || !wanted.length ? 0.5 : wanted.includes(job.role_family as never) ? 1 : 0
  const level = seniorityFit(job.seniority, profile, prefs)
  const sim = similarity === null ? 0.5 : Math.min(1, Math.max(0, (similarity - 0.45) / 0.35))
  const score = Math.round(100 * (0.35 * sim + 0.3 * Math.min(1, skills.ratio) + 0.2 * family + 0.15 * level))
  return { score, shared: skills.shared, level }
}

export function verdictFor(score: number): Verdict {
  return score >= 70 ? 'strong' : score >= 50 ? 'stretch' : 'skip'
}

export function heuristicExplanation(job: MatchableJob, profile: ResumeProfile, prefs: Preferences, similarity: number | null): { score: number; verdict: Verdict; explanation: Explanation } {
  const { score, shared, level } = heuristicScore(job, profile, prefs, similarity)
  const strengths = shared.length ? [`Uses ${shared.slice(0, 4).join(', ')}`] : []
  if (level >= 1) strengths.push('Right level for you')
  const stretches = level < 0.6 ? ['Different level from your current role'] : []
  return {
    score,
    verdict: verdictFor(score),
    explanation: {
      why: shared.length ? `Overlaps with your experience in ${shared.slice(0, 3).join(', ')}.` : `Matches the kind of ${job.role_family ?? ''} role you're looking for.`.replace('  ', ' '),
      strengths,
      stretches,
      interviewLikelihood: score >= 75 ? 'high' : score >= 55 ? 'medium' : 'low',
      similarity,
      source: 'heuristic',
    },
  }
}

/** Which verdicts a candidate sees, by how picky they asked us to be. Skips are stored, never shown. */
export function visibleVerdicts(strictness: Preferences['strictness']): Verdict[] {
  return strictness === 'strict' ? ['strong'] : ['strong', 'stretch']
}
