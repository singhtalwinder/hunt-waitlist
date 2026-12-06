import { convertAmount, type Rates } from '@/lib/currency'
import { isManagementLevel, type Preferences, type ResumeProfile } from '@/lib/candidate/profile'
import type { RoleFamily, Seniority } from '@/lib/engine/classify'
import { mergeRoleFamily, mergeSeniority } from '@/lib/engine/facts/merge'
import { regionForCountry } from '@/lib/engine/location'
import { familyFromProfile, profileFromTitle, profilesFromTitles, skillsetFits, titlesCompatible, type TitleProfile } from '@/lib/engine/title-profile'
import { locationZoneGap, passesSignals, ZONE_SCORE_PER_HOUR, type CandidateSignals, type JobSignals } from './signals'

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
  /** Company industry, when we have classified the employer. */
  industry?: string | null
  description?: string | null
  /** The model's reading of the title when the rules could not place it (`title_profiles`). Filled in by matching. */
  title_profile?: TitleProfile | null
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
 * Whether a job is somewhere they want to work. On-site, hybrid, and jobs that never said how they work must
 * name one of the countries — a blank location is not worldwide. Remote jobs open to the whole world pass;
 * ones limited to a region pass when that region holds a wanted country.
 */
export function inWantedCountries(job: Pick<MatchableJob, 'workplace' | 'countries' | 'remote_scope'>, want: string[]): boolean {
  if (!want.length) return true
  const countries = job.countries ?? []
  const listed = countries.some((c) => want.includes(c))
  if (listed) return true
  if (job.workplace !== 'remote') return false
  if (!job.remote_scope || job.remote_scope === 'global') return true
  if (job.remote_scope === 'other') return false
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

/** Years a posting may ask above what they have before we hide it. Strict mode allows none. */
export const YEARS_SLACK = 2

const INDUSTRY_AVOID: Partial<Record<Preferences['avoid'][number], readonly string[]>> = {
  finance: ['financial_services', 'insurance'],
  healthcare: ['healthcare_providers', 'pharma_biotech', 'medical_devices'],
  defense: ['aerospace_defense'],
}
const CRYPTO = /\b(crypto|cryptocurrenc(?:y|ies)|web3|blockchain|defi|nfts?)\b/gi
const GAMBLING = /\b(gambling|casino|casinos|betting|i[- ]?gaming|sportsbook)\b/gi

/** A theme is the business when the title or the opening says it, or the posting keeps coming back to it. One passing mention deep in the text is not. */
function isAbout(re: RegExp, title: string, description: string | null): boolean {
  re.lastIndex = 0
  if (re.test(title)) return true
  const text = description ?? ''
  re.lastIndex = 0
  if (re.test(text.slice(0, 400))) return true
  return (text.match(re)?.length ?? 0) >= 2
}

/** Company industries to leave out of the shortlist for what they ticked, so those jobs don't take shortlist slots. */
export function avoidedIndustries(avoid: Preferences['avoid']): string[] {
  return [...new Set(avoid.flatMap((a) => INDUSTRY_AVOID[a] ?? []))]
}

/**
 * Dealbreakers they ticked in onboarding, applied only when the listing or employer actually says so. "Avoid finance"
 * means the industry (banks, insurers), and never the work they are aiming for: an accountant who ticks it still
 * wants accountant roles, so a kind of work they want is not avoided by family.
 */
function passesAvoid(job: MatchableJob, avoid: Preferences['avoid'], wantedFamilies: readonly string[] = []): boolean {
  const family = familyFromProfile(jobProfile(job))
  if (avoid.includes('contract') && (job.employment_type === 'contract' || job.employment_type === 'temporary')) return false
  const facts = job.job_facts
  if (avoid.includes('oncall') && facts?.on_call === true) return false
  if (avoid.includes('travel') && facts?.travel === 'frequent') return false
  if (avoid.includes('clearance') && facts?.clearance === 'required') return false
  if (avoid.includes('finance') && ((family === 'finance' && !wantedFamilies.includes('finance')) || INDUSTRY_AVOID.finance?.includes(job.industry ?? ''))) return false
  if (avoid.includes('healthcare') && ((family === 'healthcare' && !wantedFamilies.includes('healthcare')) || INDUSTRY_AVOID.healthcare?.includes(job.industry ?? ''))) return false
  if (avoid.includes('defense') && INDUSTRY_AVOID.defense?.includes(job.industry ?? '')) return false
  if (avoid.includes('crypto') || avoid.includes('gambling')) {
    if (avoid.includes('crypto') && isAbout(CRYPTO, job.title, job.description ?? null)) return false
    if (avoid.includes('gambling') && isAbout(GAMBLING, job.title, job.description ?? null)) return false
  }
  return true
}

/**
 * What a job is, as best we know, from the most reliable source down: the words of the title when they are sure; the
 * family we hold for it (read by rules at ingest, or from the posting text via `job_facts`); the model's label for
 * the title (`title_profiles`); else unsure. A `low` answer means "we do not know", never "other".
 */
export function jobProfile(job: Pick<MatchableJob, 'title' | 'role_family' | 'title_profile'>): TitleProfile {
  const fromWords = profileFromTitle(job.title)
  if (fromWords.confidence === 'high') return fromWords
  if (job.role_family && job.role_family !== 'other') return profileFromTitle(job.title, job.role_family)
  return job.title_profile ?? fromWords
}

/** The family of the work if we are sure of it, else null. A generalist (GM, Country Manager) counts as operations. */
export function jobFamily(job: Pick<MatchableJob, 'title' | 'role_family' | 'title_profile'>): RoleFamily | null {
  return familyFromProfile(jobProfile(job))
}

/**
 * Whether a job title is the kind of role they asked for. Titles are grouped by shape (hands-on, function manager,
 * generalist P&L, functional C-level) rather than listed by name — Country Manager fits an ops director; a CTO does not.
 * Empty targets mean "no title constraint"; a title we cannot read never rules a job out.
 */
export function titleFitsTargets(jobTitle: string, targets: readonly string[], jobFamilyOverride?: string | null): boolean {
  return titlesCompatible(profileFromTitle(jobTitle, jobFamilyOverride), profilesFromTitles(targets))
}

/** Rules a job must pass before it's worth a model call. A job whose kind of work we cannot read passes this gate and goes to the ranker. */
export function passesHardFilters(job: MatchableJob, prefs: Preferences, rates?: Rates, who?: CandidateSignals): boolean {
  if (!passesSignals(job, who)) return false
  const profile = jobProfile(job)
  if (prefs.roleFamilies.length && profile.confidence === 'high') {
    const family = familyFromProfile(profile)
    if (family) {
      if (!prefs.roleFamilies.includes(family as never)) return false
    } else if (prefs.targetRoles.length && !titlesCompatible(profile, who?.targetProfiles ?? profilesFromTitles(prefs.targetRoles))) {
      return false
    }
  }
  if (who?.skills || who?.families) {
    // Only a job we are sure about is held to a specialist family; one we cannot read can still be held to the craft skills it lists.
    const family = familyFromProfile(profile) ?? 'other'
    if (!skillsetFits({ family, requiredSkills: job.job_facts?.required_skills }, { families: who.families ?? prefs.roleFamilies, skills: who.skills })) {
      return false
    }
  }
  // Titles only say "manager" for people managers (never "Product Manager"), so this is safe to filter on.
  if (prefs.track === 'ic' && isManagementLevel(job.seniority)) return false
  if (prefs.track === 'management') {
    if (job.job_facts?.manages_people === false) return false
    if (job.seniority && LADDER.includes(job.seniority as Seniority)) return false
  }
  if (prefs.seniorities.length && job.seniority && !prefs.seniorities.includes(job.seniority as never)) return false
  if (!passesAvoid(job, prefs.avoid, prefs.roleFamilies)) return false
  if (job.regions?.length && job.remote_scope !== 'global' && !job.regions.some((r) => prefs.regions.includes(r as never))) return false
  if (job.workplace && job.workplace !== 'unknown' && !prefs.workplaces.includes(job.workplace as never)) return false
  if (!inWantedCountries(job, prefs.workCountries)) return false
  if (prefs.employmentTypes.length && job.employment_type) {
    const type = job.employment_type === 'temporary' ? 'contract' : job.employment_type
    if (!prefs.employmentTypes.includes(type as never)) return false
  }
  if (who?.yearsExperience != null && job.job_facts?.years_min != null) {
    const slack = prefs.strictness === 'strict' ? 0 : YEARS_SLACK
    if (job.job_facts.years_min > who.yearsExperience + slack) return false
  }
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

/** Points to take off for how far the team's hours are. Zero when we cannot tell, or the job is on-site. */
export function timezoneScoreDelta(job: Pick<MatchableJob, 'workplace' | 'countries' | 'remote_scope'> & { job_facts?: JobSignals | null }, who?: CandidateSignals, now = new Date()): number {
  const gap = locationZoneGap(job, who, now)
  if (gap == null || gap <= 0) return 0
  return -Math.round(gap * ZONE_SCORE_PER_HOUR)
}

export function verdictFor(score: number): Verdict {
  return score >= 70 ? 'strong' : score >= 50 ? 'stretch' : 'skip'
}

/** Apply the timezone delta and refresh the verdict so a far-away 90 does not stay a strong fit. */
export function applyTimezoneScore<T extends { score: number; verdict: Verdict }>(pick: T, job: Parameters<typeof timezoneScoreDelta>[0], who?: CandidateSignals, now = new Date()): T {
  const score = Math.max(0, Math.min(100, pick.score + timezoneScoreDelta(job, who, now)))
  return { ...pick, score, verdict: verdictFor(score) }
}

/**
 * Cheap, explainable score used when the model is unavailable and as a tie-breaker for which
 * shortlisted jobs are worth sending to the model at all.
 */
export function heuristicScore(job: MatchableJob, profile: ResumeProfile, prefs: Preferences, similarity: number | null, who?: CandidateSignals) {
  const skills = skillOverlap(job.skills, profile.skills)
  const wanted = prefs.roleFamilies.length ? prefs.roleFamilies : profile.roleFamilies
  const familyKey = jobFamily(job)
  const family = !familyKey || !wanted.length ? 0.5 : wanted.includes(familyKey as never) ? 1 : 0
  const level = seniorityFit(job.seniority, profile, prefs)
  const sim = similarity === null ? 0.5 : Math.min(1, Math.max(0, (similarity - 0.45) / 0.35))
  const score = Math.round(100 * (0.35 * sim + 0.3 * Math.min(1, skills.ratio) + 0.2 * family + 0.15 * level))
  return { score: Math.max(0, score + timezoneScoreDelta(job, who)), shared: skills.shared, level }
}

export function heuristicExplanation(job: MatchableJob, profile: ResumeProfile, prefs: Preferences, similarity: number | null, who?: CandidateSignals): { score: number; verdict: Verdict; explanation: Explanation } {
  const { score, shared, level } = heuristicScore(job, profile, prefs, similarity, who)
  const strengths = shared.length ? [`Uses ${shared.slice(0, 4).join(', ')}`] : []
  if (level >= 1) strengths.push('Right level for you')
  const stretches = level < 0.6 ? ['Different level from your current role'] : []
  const gap = locationZoneGap(job, who)
  if (gap != null && gap >= 3) stretches.push(`Working hours are about ${Math.round(gap)} hours from yours`)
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

/**
 * Postings that are the same job listed several times: one per branch city, per requisition code, per shift.
 * Same employer plus the title once codes, brackets and a trailing "_City" are stripped.
 */
export function dedupeKey(job: Pick<MatchableJob, 'company_id' | 'title'>): string {
  const stripped = job.title
    .toLowerCase()
    .replace(/[([{][^)\]}]*[)\]}]/g, ' ')
    .replace(/(?<![\p{L}\d])\d{3,}(?![\p{L}\d])/gu, ' ')
  const parts = stripped.split('_').map((p) => p.trim()).filter(Boolean)
  const head = parts.length >= 3 ? parts.slice(0, -1) : parts
  return `${job.company_id}|${head.join(' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`
}

/** One posting per `dedupeKey`, keeping the one `better` prefers. Order of the survivors follows the input. */
export function dedupeJobs<T extends Pick<MatchableJob, 'company_id' | 'title'>>(jobs: readonly T[], better: (a: T, b: T) => number): T[] {
  const best = new Map<string, T>()
  for (const job of jobs) {
    const key = dedupeKey(job)
    const held = best.get(key)
    if (!held || better(job, held) > 0) best.set(key, job)
  }
  return jobs.filter((job) => best.get(dedupeKey(job)) === job)
}
