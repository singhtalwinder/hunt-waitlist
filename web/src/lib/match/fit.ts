/**
 * Checks of what a posting requires against what a resume shows, beyond title and level: licences and certifications,
 * the skills the posting lists as must-haves, and the years it asks for. All of them read the structured facts from
 * `job_facts`, and none ever act on a posting that has not been read: an unknown is not a mismatch.
 */
import type { ResumeProfile } from '@/lib/candidate/profile'

/** Years a posting may ask above what they have and still be a strong match. */
export const YEARS_FLEX = 1
/** A posting that caps its years this far below what they have is a step down. */
export const OVERQUALIFIED_BY = 4

/** The words of a resume the checks look things up in, lowercased: skills, titles, achievements, degrees and the summary. */
export function resumeEvidence(profile: Pick<ResumeProfile, 'headline' | 'summary' | 'skills' | 'experience' | 'education'>): string {
  return [
    profile.headline,
    profile.summary,
    ...profile.skills,
    ...profile.experience.flatMap((e) => [e.title, e.company, ...e.highlights]),
    ...profile.education.flatMap((e) => [e.degree ?? '', e.school]),
  ]
    .join(' \n ')
    .toLowerCase()
}

/** Below this much resume text there is nothing to hold a posting's requirements against, so none are applied. */
export const MIN_EVIDENCE_CHARS = 250

/**
 * Too little to call anything a strong match: no work history (and not a fresh graduate, who has none by definition),
 * almost no skills and no role they are aiming for.
 */
export function isThinProfile(
  profile: Pick<ResumeProfile, 'experience' | 'skills'>,
  prefs: { freshGraduate?: boolean; targetRoles: readonly string[] },
): boolean {
  return profile.experience.length === 0 && !prefs.freshGraduate && profile.skills.length < 3 && prefs.targetRoles.length === 0
}

// ---- licences and certifications ---------------------------------------------------------------------------------------

interface Credential {
  id: string
  /** What a posting's required-skill entry looks like when it asks for it. Tested against each entry on its own. */
  asks: RegExp
  /** What a resume shows when someone has it, or the work that comes with it. */
  has: RegExp
  /** A licence the law requires for the work: the job is not theirs without it. Otherwise it only lowers the verdict to a stretch. */
  licence: boolean
}

const CREDENTIALS: Credential[] = [
  { id: 'CPA', asks: /^(?:active |valid |us |u\.s\. )?(?:cpa|certified public accountant)\b/i, has: /\bcpa\b|certified public account|chartered account|\bacca\b|\bcma\b|\bicai\b/, licence: true },
  { id: 'FINRA licence', asks: /^series ?\d+|^finra\b|^sie\b/i, has: /series ?\d+|finra|\bsie\b|licensed (?:financial|securities|broker)/, licence: true },
  { id: 'nursing licence', asks: /registered nurse|^rn\b|nursing licen|\brn licen|\blpn\b|nurse practitioner/i, has: /\bnurs|\brn\b|\bbsn\b|\blpn\b/, licence: true },
  { id: 'medical licence', asks: /medical licen|^physician\b|board[- ]certified|^md\b|\bmedical doctor\b/i, has: /\bmd\b|physician|\bdoctor\b|mbbs|medical doctor|clinician|surgeon/, licence: true },
  { id: 'bar admission', asks: /bar (?:admission|membership|license|licence)|admitted to (?:the )?bar|licensed attorney|^jd\b|juris doctor/i, has: /\bjd\b|juris|\bllb\b|\bllm\b|attorney|lawyer|bar admission|advocate|solicitor|barrister|counsel/, licence: true },
  { id: 'engineering licence', asks: /professional engineer|^pe licen|^p\.?eng\b|chartered engineer|^ceng\b|\bpe stamp/i, has: /professional engineer|\bp\.?eng\b|chartered engineer|\bceng\b|\bpe\b licen/, licence: true },
  { id: 'teaching licence', asks: /teaching (?:licen|certif|credential)|teacher (?:licen|certif)|^qts\b/i, has: /teacher|teaching|\bqts\b|lecturer|instructor|educator/, licence: true },
  { id: 'CFA', asks: /^cfa\b|chartered financial analyst/i, has: /\bcfa\b|chartered financial analyst/, licence: false },
  { id: 'PMP', asks: /^pmp\b|project management professional/i, has: /\bpmp\b|project management professional/, licence: false },
  { id: 'CISSP', asks: /^cissp\b|^cism\b|^oscp\b|^ceh\b/i, has: /cissp|cism|oscp|\bceh\b/, licence: false },
  { id: 'Six Sigma', asks: /^(?:lean )?six sigma (?:black|green) belt|^(?:black|green) belt\b/i, has: /six sigma|lean|black belt|green belt/, licence: false },
]

/** An entry that offers a way around the credential ("CPA or equivalent", "CPA preferred") is not a requirement. */
const OPTIONAL = /\bor (?:equivalent|similar|comparable)\b|\bpreferred\b|\bdesired\b|\ba plus\b|\bbonus\b|\bin progress\b|\beligible\b|\bcandidate\b/i

export interface MissingCredential {
  id: string
  licence: boolean
}

/** Credentials a posting lists as required that nothing on the resume shows. Empty for a resume too thin to say. */
export function missingCredentials(required: readonly string[] | null | undefined, evidence: string | null | undefined): MissingCredential[] {
  if (!required?.length || !evidence || evidence.length < MIN_EVIDENCE_CHARS) return []
  const out: MissingCredential[] = []
  for (const c of CREDENTIALS) {
    if (!required.some((r) => c.asks.test(r.trim()) && !OPTIONAL.test(r))) continue
    if (!c.has.test(evidence)) out.push({ id: c.id, licence: c.licence })
  }
  return out
}

// ---- required skills -----------------------------------------------------------------------------------------------------

const ALIASES: Record<string, string[]> = {
  javascript: ['js', 'node', 'nodejs', 'typescript'],
  typescript: ['ts', 'javascript'],
  'c#': ['.net', 'dotnet', 'csharp'],
  '.net': ['c#', 'dotnet', 'asp.net', 'csharp'],
  golang: ['go'],
  postgresql: ['postgres', 'sql'],
  kubernetes: ['k8s'],
  'machine learning': ['ml', 'deep learning', 'ai'],
  'artificial intelligence': ['ai', 'machine learning'],
  excel: ['spreadsheets'],
  'ci/cd': ['cicd', 'jenkins', 'github actions', 'gitlab'],
}
const STOP = new Set(['and', 'the', 'for', 'with', 'of', 'to', 'in', 'a', 'an', 'on', 'or', 'skills', 'skill', 'knowledge', 'experience', 'ability', 'strong', 'excellent', 'good', 'understanding', 'working', 'proficiency', 'proficient', 'familiarity', 'management'])

const wordIn = (text: string, word: string): boolean => {
  const i = text.indexOf(word)
  if (i < 0) return false
  const re = new RegExp(`(?<![\\p{L}\\p{N}+#])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u')
  return re.test(text)
}

/** Whether the resume shows this skill: the phrase itself, a known alias, or most of its distinctive words. */
function showsSkill(skill: string, evidence: string): boolean {
  const phrase = skill.toLowerCase().replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim()
  if (!phrase) return true
  if (wordIn(evidence, phrase)) return true
  if ((ALIASES[phrase] ?? []).some((a) => wordIn(evidence, a))) return true
  const words = phrase.split(/[^\p{L}\p{N}+#.]+/u).filter((w) => w.length >= 2 && !STOP.has(w))
  if (!words.length) return true
  const seen = words.filter((w) => wordIn(evidence, w) || (ALIASES[w] ?? []).some((a) => wordIn(evidence, a))).length
  return seen / words.length >= 0.5
}

export interface Coverage {
  covered: number
  total: number
  ratio: number
  missing: string[]
}

/** How much of the posting's must-have list the resume shows. null when the list is too short to judge by or the resume too thin. */
export function requiredCoverage(required: readonly string[] | null | undefined, evidence: string | null | undefined): Coverage | null {
  if (!required || required.length < 4 || !evidence || evidence.length < MIN_EVIDENCE_CHARS) return null
  const list = required.slice(0, 12)
  const missing = list.filter((s) => !showsSkill(s, evidence))
  return { covered: list.length - missing.length, total: list.length, ratio: (list.length - missing.length) / list.length, missing }
}

/** Below this share of the must-haves shown, a job is at best a stretch. */
export const MIN_COVERAGE_FOR_STRONG = 0.35

// ---- the verdict ceiling ---------------------------------------------------------------------------------------------------

/**
 * Why a job cannot be a "strong" match for this person, whatever the model said: the posting asks for something the
 * resume does not show. Empty when nothing stands in the way.
 */
export function strongBlockers(
  job: { job_facts?: { required_skills?: string[] | null; years_min?: number | null; years_max?: number | null } | null },
  who: { evidence?: string; yearsExperience: number | null } | undefined,
): string[] {
  if (!who) return []
  const out: string[] = []
  const facts = job.job_facts
  // A year over is within reach; the score drops with each year beyond that (see `yearsScoreDelta`).
  if (facts?.years_min != null && who.yearsExperience != null && facts.years_min - who.yearsExperience > YEARS_FLEX) out.push(`asks ${facts.years_min}+ years`)
  if (facts?.years_max != null && who.yearsExperience != null && who.yearsExperience - facts.years_max >= OVERQUALIFIED_BY) out.push(`aimed at ${facts.years_max} years or fewer`)
  for (const m of missingCredentials(facts?.required_skills, who.evidence)) out.push(`requires ${m.id}`)
  const coverage = requiredCoverage(facts?.required_skills, who.evidence)
  if (coverage && coverage.ratio < MIN_COVERAGE_FOR_STRONG) out.push(`resume shows ${coverage.covered} of ${coverage.total} required skills`)
  return out
}
