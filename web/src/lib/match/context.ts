/**
 * What matching needs to know about a candidate, and about a batch of jobs, shared by the matcher and by the sweep
 * that removes matches which no longer pass the rules.
 */
import { aiConfigured } from '@/lib/ai/models'
import { candidateTitles, readPreferences, readProfile, wantedRoleFamilies, wantedSeniorities, type Preferences, type ResumeProfile } from '@/lib/candidate/profile'
import { chunk } from '@/lib/db/paginate'
import { yearsFromHistory } from '@/lib/candidate/history'
import { profileFromTitle, titleKey, type TitleProfile } from '@/lib/engine/title-profile'
import { resolveTitleProfiles } from '@/lib/engine/titles/label'
import type { ServiceClient } from '@/lib/supabase/service'
import { isThinProfile, resumeEvidence } from './fit'
import type { MatchableJob } from './score'
import { candidateSignals, type CandidateSignals, type JobSignals } from './signals'

export interface CandidateContext {
  profile: ResumeProfile
  prefs: Preferences
  /** Preferences as matching applies them: the families and levels they are really after, not only what they saved. */
  matchPrefs: Preferences
  families: Preferences['roleFamilies']
  seniorities: Preferences['seniorities']
  who: CandidateSignals
  /** No work history, almost no skills and no role they are aiming for (no resume, nothing filled in): too little to call anything a strong match. */
  thin: boolean
}

/**
 * `label` lets the model read target and past titles the rules cannot place (and saves the answer). Off for a sweep,
 * which should only use what is already known.
 */
export async function prepareCandidate(
  db: ServiceClient,
  row: { parsed_profile: unknown; preferences: unknown },
  options: { label?: boolean } = {},
): Promise<CandidateContext | null> {
  const profile = readProfile(row.parsed_profile)
  if (!profile) return null
  const prefs = readPreferences(row.preferences, profile)
  // A failure just leaves those titles unread: the rules' reading still applies.
  const readings = await resolveTitleProfiles(db, candidateTitles(profile, prefs), { label: options.label && aiConfigured() }).catch(() => new Map<string, TitleProfile>())
  const families = wantedRoleFamilies(profile, prefs, readings)
  const seniorities = wantedSeniorities(prefs)
  const evidence = resumeEvidence(profile)
  // No resume, so no years on it: add up the work history they typed. A fresh graduate has none by definition.
  const yearsExperience = profile.yearsExperience ?? (prefs.freshGraduate && !profile.experience.length ? 0 : yearsFromHistory(profile.experience))
  const who = candidateSignals({
    // Someone who listed no language is taken to speak English only, so a posting that needs Dutch or Japanese is not theirs.
    languages: profile.languages.length ? profile.languages : ['English'],
    homeCountry: prefs.homeCountry,
    sponsorship: prefs.sponsorship,
    yearsExperience,
    skills: profile.skills,
    evidence,
    location: prefs.homePlace ?? profile.location,
    relocation: prefs.relocation,
    families,
    targetProfiles: prefs.targetRoles.map((t) => readings.get(titleKey(t)) ?? profileFromTitle(t)),
  })
  const thin = isThinProfile(profile, prefs)
  return {
    profile,
    prefs,
    matchPrefs: { ...prefs, roleFamilies: families, seniorities },
    families,
    seniorities,
    who,
    thin,
  }
}

/** The model's label for each job's title where the rules could not place it. A cache read only, never a model call. */
export async function withTitleProfiles<T extends MatchableJob>(db: ServiceClient, jobs: readonly T[]): Promise<T[]> {
  const readings = await resolveTitleProfiles(db, jobs.map((j) => j.title), { label: false }).catch(() => new Map<string, TitleProfile>())
  return jobs.map((j) => ({ ...j, title_profile: readings.get(titleKey(j.title)) ?? null }))
}

export const JOB_COLUMNS_PLAIN =
  'id, title, company_id, role_family, seniority, skills, regions, countries, remote_scope, workplace, employment_type, salary_min, salary_max, salary_currency, location_raw, description, companies(name, industry)'

export const FACT_COLUMNS = 'languages, timezone_limit, visa_sponsorship, role_family, seniority, years_min, years_max, required_skills, nice_skills, education, summary, clearance, travel, on_call, manages_people, confidence'

export const JOB_COLUMNS = `${JOB_COLUMNS_PLAIN}, job_facts(${FACT_COLUMNS})`

/** Current `job_facts` for these jobs, keyed by job id. */
export async function loadFacts(db: ServiceClient, ids: readonly string[]): Promise<Map<string, JobSignals>> {
  const out = new Map<string, JobSignals>()
  for (const part of chunk([...ids], 100)) {
    const { data, error } = await db.from('job_facts').select(`job_id, ${FACT_COLUMNS}`).in('job_id', part)
    if (error) throw error
    for (const row of (data ?? []) as Array<JobSignals & { job_id: string }>) out.set(row.job_id, row)
  }
  return out
}
