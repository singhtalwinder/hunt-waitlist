/**
 * Structured facts read from a job's own text: what level and experience it asks for, whether it sponsors visas,
 * required languages, and so on. The regex classifiers in `classify.ts` only see the title; this reads the
 * description, which is where most of these signals are.
 *
 * Two layers keep it honest. The prompt tells the model to say "unknown" rather than guess. Then `normalizeJobFacts`
 * checks every claim it can against the posting itself (a visa quote must appear in the text, "5 years" must be in
 * the text, a language must be named in it) and turns anything it can't back up into "unknown". A confident wrong
 * answer therefore degrades to no signal instead of reaching matching.
 */
import { createHash } from 'node:crypto'
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { fastModel, fastModelId, fastProviderOptions } from '@/lib/ai/models'
import { languagesIn, scriptLanguages } from '@/lib/languages'
import { ROLE_FAMILIES, SENIORITIES, type RoleFamily } from '../classify'

export const EDUCATION = ['none', 'high_school', 'vocational', 'bachelors', 'masters', 'phd'] as const
export const TRI = ['yes', 'no', 'unknown'] as const
export const CLEARANCE = ['none', 'required', 'unknown'] as const
export const TRAVEL = ['none', 'occasional', 'frequent', 'unknown'] as const
export const CONFIDENCE = ['high', 'medium', 'low'] as const

/** One line per family, shown to the model. Names alone are ambiguous ("security" is cybersecurity, not guards). */
export const FAMILY_DEFINITIONS: Record<RoleFamily, string> = {
  engineering: 'building software or firmware: backend, frontend, mobile, full-stack, QA and test automation',
  data: 'data analysts, analytics engineers, data engineers, BI, statisticians',
  ml_ai: 'machine learning and AI engineers and researchers, applied scientists',
  infrastructure: 'DevOps, SRE, cloud, networks, IT support and system administration',
  security: 'CYBERSECURITY only: application security, SOC, penetration testing, security engineering, GRC. Physical security, guards and close protection are NOT this',
  product: 'product managers and owners, technical program and project managers',
  design: 'UX, UI, product, brand and graphic design',
  sales: 'sales, account executives, business development, sales and solutions engineers, real estate and insurance sales',
  marketing: 'marketing, growth, content, communications, PR, community',
  customer: 'customer support, success, service, call centres, implementation and onboarding',
  operations: 'business operations, administration, strategy, chief of staff, procurement, supply-chain planning, facilities',
  people: 'recruiting, HR, people operations, learning and development',
  finance: 'accounting, FP&A, tax, audit, banking, lending, underwriting, trading, treasury',
  legal: 'lawyers, counsel, paralegals, compliance and regulatory',
  hardware: 'physical engineering: mechanical, electrical, civil, chemical, aerospace, manufacturing and hardware design',
  science: 'lab and research scientists outside ML, clinical research, R&D',
  healthcare: 'clinical care: nurses, doctors, therapists, pharmacists, technicians, care workers',
  social_services: 'social work, counselling, community and youth work, housing support',
  education: 'teaching, instruction, tutoring, school and student services',
  logistics: 'drivers, warehouse, freight, dispatch, couriers',
  skilled_trades: 'technicians, mechanics, electricians, construction trades, maintenance, production operators',
  retail_hospitality: 'stores, restaurants, hotels, fitness, personal care, front-of-house',
  media: 'journalism, video, audio, writing, editing, creative production, game art',
  other: 'only when nothing else fits, including physical security and protective services',
}

const SENIORITY_GUIDE = [
  'intern: internships, working students, placements',
  'junior: entry level, graduate, associate, 0-2 years',
  'mid: a normal individual contributor, roughly 2-5 years, or no level words at all',
  'senior: "Senior" or "Lead" individual contributor, roughly 5+ years, owns work end to end',
  'staff: staff-level technical leadership across teams',
  'principal: principal, distinguished, fellow',
  'manager: manages a team of individual contributors',
  'director: Director or Head of a function, manages managers',
  'executive: VP and above, C-level',
  '"Member of Technical Staff" is NOT staff: level it by years and scope. Account Executive, Business Development Manager and Product Manager are individual contributors unless the posting says they have direct reports.',
].join('\n- ')

/** What the model returns. Strings it may leave null are normalised afterwards. */
export const jobFactsSchema = z.object({
  roleFamily: z.enum(ROLE_FAMILIES).describe('The kind of work, judged from the responsibilities and not only the title. See the family definitions.'),
  seniority: z.enum(SENIORITIES).nullable().describe('Level of the role per the level guide. null if truly unclear.'),
  yearsMin: z.number().int().nullable().describe('Minimum years of experience the posting asks for, as written. null if it names none.'),
  yearsMax: z.number().int().nullable().describe('Upper end of a stated range ("3-5 years" is 3 and 5). null if there is no range.'),
  managesPeople: z.boolean().nullable().describe('True only if the posting says the role has direct reports or leads a team. null if it does not say.'),
  requiredSkills: z.array(z.string()).max(12).describe('Skills, tools or qualifications the posting requires, as short canonical names.'),
  niceSkills: z.array(z.string()).max(8).describe('Skills listed as preferred, a plus or nice to have.'),
  education: z.enum(EDUCATION).nullable().describe('Minimum education the posting requires. "none" only if it explicitly says no degree is needed. null if not mentioned.'),
  visaSponsorship: z.enum(TRI).describe('"yes" or "no" only if the text says so explicitly (including "must be authorised to work in X without sponsorship" = no). Otherwise unknown.'),
  visaEvidence: z.string().nullable().describe('The exact sentence or phrase from the posting that states the visa position. Required when visaSponsorship is yes or no.'),
  clearance: z.enum(CLEARANCE).describe('"required" if a government security clearance is required or must be obtainable; "none" ONLY if the posting explicitly says no clearance is needed; otherwise unknown (the usual case).'),
  languages: z
    .array(z.string())
    .max(5)
    .describe(
      'Human languages (not programming languages) the candidate MUST be able to work in, as English names ("fluent German", "business-level Japanese", "Japanese N2"). ' +
        'Matching drops candidates who lack a listed language, so list only real requirements. ' +
        'Leave out any language the posting calls preferred, a plus, optional, an advantage, helpful, nice to have or welcome ("日本語が話せると尚可", "English is a plus"). ' +
        'A posting written in a language other than English implies that language is required unless it says English is enough. ' +
        'List English only when the posting explicitly requires it.',
    ),
  travel: z.enum(TRAVEL).describe('How much travel the role requires. "none" ONLY if the posting says no travel; unknown if travel is not mentioned (the usual case).'),
  onCall: z.boolean().nullable().describe('True if on-call, rota or emergency cover is part of the role. null if not mentioned.'),
  timezoneLimit: z.string().nullable().describe('Timezone or overlap hours a remote role requires, e.g. "US Eastern". null if none.'),
  domain: z.string().nullable().describe('The product or problem area in 2-4 words, e.g. "payments infrastructure", "pediatric nursing". null if generic.'),
  confidence: z.enum(CONFIDENCE).describe('Your confidence in the above given how much the posting says. low for very short or vague postings.'),
})
export type RawJobFacts = z.infer<typeof jobFactsSchema>

/** Facts as stored: the shape of a `job_facts` row, minus bookkeeping. */
export interface JobFacts {
  role_family: string
  seniority: string | null
  years_min: number | null
  years_max: number | null
  manages_people: boolean | null
  required_skills: string[]
  nice_skills: string[]
  education: string | null
  visa_sponsorship: 'yes' | 'no' | 'unknown'
  visa_evidence: string | null
  clearance: 'none' | 'required' | 'unknown'
  languages: string[]
  travel: 'none' | 'occasional' | 'frequent' | 'unknown'
  on_call: boolean | null
  timezone_limit: string | null
  domain: string | null
  summary: string
  confidence: 'high' | 'medium' | 'low'
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const clean = (s: string | null | undefined, max: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}
const uniq = (list: string[], max: number) => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const item = clean(raw, 60)
    if (!item || seen.has(item.toLowerCase())) continue
    seen.add(item.toLowerCase())
    out.push(item)
    if (out.length >= max) break
  }
  return out
}

/** Whether `quote` really appears in `text`, ignoring case, punctuation and whitespace differences. */
export function quoteAppears(quote: string, text: string): boolean {
  const q = squash(quote)
  return q.length >= 8 && squash(text).includes(q)
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 }
const YEAR_WORDS = String.raw`(?:years?|yrs?|jahre\w*|ans|años|anos|anni|jaar|år)`

/** Every number the text pairs with "years" ("5+ years", "3-5 years", "five (5) years of experience"). */
export function yearsMentioned(text: string): Set<number> {
  const found = new Set<number>()
  const numeric = new RegExp(String.raw`(\d{1,2})(?:\s*(?:-|–|—|to|bis|à|a)\s*(\d{1,2}))?\s*\+?\s*\)?[^\d\n]{0,24}?\b${YEAR_WORDS}\b`, 'giu')
  for (const m of text.matchAll(numeric)) {
    found.add(Number(m[1]))
    if (m[2]) found.add(Number(m[2]))
  }
  const words = new RegExp(String.raw`\b(${Object.keys(NUMBER_WORDS).join('|')})\b[^\d\n]{0,24}?\b${YEAR_WORDS}\b`, 'giu')
  for (const m of text.matchAll(words)) found.add(NUMBER_WORDS[m[1].toLowerCase()])
  return found
}

/** Languages are checked by their English name or common native name; a language the text never names is dropped. */
const NATIVE_NAMES: Record<string, string[]> = {
  german: ['deutsch', 'german'],
  french: ['français', 'francais', 'french'],
  spanish: ['español', 'espanol', 'spanish', 'castellano'],
  italian: ['italiano', 'italian'],
  dutch: ['nederlands', 'dutch'],
  portuguese: ['português', 'portugues', 'portuguese'],
  polish: ['polski', 'polish'],
  swedish: ['svenska', 'swedish'],
  mandarin: ['mandarin', 'chinese', '中文', '华语', '國語', '国语', '普通话', '普通話'],
  cantonese: ['cantonese', '廣東話', '广东话', '粵語', '粤语'],
  japanese: ['japanese', '日本語', '日本语'],
  korean: ['korean', '한국어', '한글'],
  hindi: ['hindi', 'हिन्दी', 'हिंदी'],
  arabic: ['arabic', 'العربية', 'عربي'],
  thai: ['thai', 'ภาษาไทย', 'ไทย'],
  vietnamese: ['vietnamese', 'tiếng việt', 'tieng viet'],
  indonesian: ['indonesian', 'bahasa indonesia'],
  malay: ['malay', 'bahasa melayu'],
  russian: ['russian', 'русский'],
  turkish: ['turkish', 'türkçe', 'turkce'],
  greek: ['greek', 'ελληνικά', 'ελληνικη'],
  tagalog: ['tagalog', 'filipino'],
  filipino: ['filipino', 'tagalog'],
  bengali: ['bengali', 'bangla', 'বাংলা'],
  tamil: ['tamil', 'தமிழ்'],
  hebrew: ['hebrew', 'עברית'],
}
export function languageNamed(language: string, text: string): boolean {
  const haystack = text.toLowerCase()
  const key = language.trim().toLowerCase()
  return (NATIVE_NAMES[key] ?? [key]).some((name) => haystack.includes(name))
}

/** A required-language claim must be backed by the text (named in it, or the posting is written in that language). */
const OPTIONAL_LANGUAGE = /\b(?:plus|bonus|advantage|asset|nice to have|preferred|optional|desirable|welcome|beneficial|an? help)\b|尚可|歓迎|優遇|望ましい|있으면 좋|우대|优先|加分|优势/iu

/**
 * Required languages in canonical lowercase names ("mandarin", "japanese"). Each must be named in the posting or be
 * the language it is written in, and English is dropped when the only mention of it sits next to a "plus/optional" word.
 */
export function requiredLanguages(claimed: string[], description: string): string[] {
  const written = new Set(scriptLanguages(description))
  const named = [...new Set(uniq(claimed, 5).flatMap(languagesIn))].filter((l) => written.has(l) || languageNamed(l, description))
  return named.filter((l) => !onlyOptional(l, description))
}

/** True when every mention of the language is in a sentence that calls it optional. */
function onlyOptional(language: string, text: string): boolean {
  const names = NATIVE_NAMES[language] ?? [language]
  const sentences = text.split(/(?<=[.!?。！？\n])\s*/u).filter((s) => names.some((n) => s.toLowerCase().includes(n)))
  if (!sentences.length) return false
  return sentences.every((s) => OPTIONAL_LANGUAGE.test(s))
}

const CLEARANCE_WORDS = /\b(security clearance|clearance|ts\/sci|top secret|secret clearance|dv cleared|sc cleared|bpss|vetting|public trust|polygraph)\b/i
const NO_CLEARANCE = /\b(no (security )?clearance|clearance (is )?(not|n't) (required|needed)|without (a )?clearance)\b/i
const TRAVEL_WORDS = /\btravel/i
const NO_TRAVEL = /\b(no travel|travel (is )?(not|n't) required|0% travel|little to no travel|minimal travel)\b/i
const NO_DEGREE = /\b(no (college |university )?degree (is )?(required|needed)|degree (is )?not required|degree(s)? (is |are )?optional)\b/i
const ON_CALL_WORDS = /\b(on[- ]call|rota|pager|out[- ]of[- ]hours|24\/7|standby)\b/i

/**
 * Turns a model answer into storable facts, discarding anything the posting doesn't support:
 * - a yes/no visa claim without a real quote from the text becomes "unknown";
 * - years must be paired with "years" somewhere in the text, and min/max are put in order;
 * - "none" for clearance, travel or degree needs an explicit statement ("no travel"), not just silence;
 * - languages must be named in the text; on-call needs on-call words; lists are de-duplicated and capped.
 */
export function normalizeJobFacts(raw: RawJobFacts, description: string): JobFacts {
  const sane = (n: number | null) => (n === null || !Number.isFinite(n) || n < 0 || n > 40 ? null : Math.round(n))
  const mentioned = yearsMentioned(description)
  let yearsMin = sane(raw.yearsMin)
  let yearsMax = sane(raw.yearsMax)
  if (yearsMin !== null && !mentioned.has(yearsMin)) yearsMin = null
  if (yearsMax !== null && !mentioned.has(yearsMax)) yearsMax = null
  if (yearsMin !== null && yearsMax !== null && yearsMin > yearsMax) [yearsMin, yearsMax] = [yearsMax, yearsMin]
  if (yearsMin === null && yearsMax !== null) {
    yearsMin = yearsMax
    yearsMax = null
  }
  // "2 years" is a minimum, not a range of 2 to 2.
  if (yearsMin !== null && yearsMax === yearsMin) yearsMax = null

  const evidence = clean(raw.visaEvidence, 300)
  const visaBacked = raw.visaSponsorship !== 'unknown' && !!evidence && quoteAppears(evidence, description)

  // A skill can't be both required and nice to have; required wins.
  const required = uniq(raw.requiredSkills, 12)
  const requiredSet = new Set(required.map((s) => s.toLowerCase()))
  const nice = uniq(raw.niceSkills, 8).filter((s) => !requiredSet.has(s.toLowerCase()))

  const clearance = raw.clearance === 'required' ? (CLEARANCE_WORDS.test(description) ? 'required' : 'unknown') : raw.clearance === 'none' ? (NO_CLEARANCE.test(description) ? 'none' : 'unknown') : 'unknown'
  const travel = raw.travel === 'none' ? (NO_TRAVEL.test(description) ? 'none' : 'unknown') : raw.travel !== 'unknown' && !TRAVEL_WORDS.test(description) ? 'unknown' : raw.travel
  const education = raw.education === 'none' && !NO_DEGREE.test(description) ? null : raw.education

  return {
    role_family: raw.roleFamily,
    seniority: raw.seniority,
    years_min: yearsMin,
    years_max: yearsMax,
    manages_people: raw.managesPeople,
    required_skills: required,
    nice_skills: nice,
    education,
    visa_sponsorship: visaBacked ? raw.visaSponsorship : 'unknown',
    visa_evidence: visaBacked ? evidence : null,
    clearance,
    languages: requiredLanguages(raw.languages, description),
    travel,
    on_call: raw.onCall === true && !ON_CALL_WORDS.test(description) ? null : raw.onCall,
    timezone_limit: clean(raw.timezoneLimit, 80),
    domain: clean(raw.domain, 80),
    // Nothing reads a posting summary, and asking the model for one was a third of the output tokens. Kept as a column for old rows.
    summary: '',
    confidence: raw.confidence,
  }
}

export interface JobFactsInput {
  title: string
  company: string
  location: string | null
  department?: string | null
  description: string
}

/** What gets sent to the model, capped so one enormous posting can't dominate the bill. */
const DESCRIPTION_CHARS = 6000
export const factsText = (job: Pick<JobFactsInput, 'description'>) => job.description.replace(/\s+/g, ' ').trim().slice(0, DESCRIPTION_CHARS)

/** Identifies the exact text the facts came from. A changed description gets a new hash and is re-extracted. */
export function descriptionHash(job: Pick<JobFactsInput, 'title' | 'description'>): string {
  return createHash('sha1').update(`${job.title}\n${factsText(job)}`).digest('hex')
}

export interface TokenUsage {
  input: number
  output: number
}

/** The part of the prompt that is identical for every job. Kept first so the provider can cache it. */
export const JOB_FACTS_INSTRUCTIONS = [
  'You read one job posting and extract structured facts for matching it to candidates.',
  'Use only what the posting says. If it does not say something, answer unknown or null; never guess from the company name or industry. Silence is not "none": a posting that never mentions travel is unknown, not "no travel".',
  'Visa and clearance claims need an exact quote copied from the posting. If you cannot quote it, answer unknown.',
  'Years of experience: take the stated minimum ("5+ years" is 5). Only years the candidate must have, not the age of the company or product.',
  '',
  'Role family (pick by the work described, not just the title):',
  ...ROLE_FAMILIES.map((f) => `- ${f}: ${FAMILY_DEFINITIONS[f]}`),
  '',
  'Seniority:',
  `- ${SENIORITY_GUIDE}`,
  'If the title states a level ("Senior", "Staff", "Intern"), use it.',
].join('\n')

export function jobFactsPrompt(job: JobFactsInput): string {
  return [
    JOB_FACTS_INSTRUCTIONS,
    '',
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    job.location ? `Location: ${job.location}` : '',
    job.department ? `Department: ${job.department}` : '',
    '',
    'Posting:',
    factsText(job),
  ]
    .filter((l, i, all) => l !== '' || all[i - 1] !== '')
    .join('\n')
}

/** Longest answer worth waiting for. A full answer is about 200 tokens; this stops a runaway one costing more. */
export const JOB_FACTS_MAX_OUTPUT_TOKENS = 700

/** One model call for one job. Throws on provider errors; callers decide whether to retry. */
export async function extractJobFacts(job: JobFactsInput, modelId: string = fastModelId()): Promise<{ facts: JobFacts; raw: RawJobFacts; usage: TokenUsage }> {
  const { output, usage } = await generateText({
    model: fastModel(modelId),
    output: Output.object({ schema: jobFactsSchema }),
    temperature: 0,
    maxOutputTokens: JOB_FACTS_MAX_OUTPUT_TOKENS,
    providerOptions: fastProviderOptions(modelId),
    prompt: jobFactsPrompt(job),
  })
  return { facts: normalizeJobFacts(output, job.description), raw: output, usage: { input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0 } }
}
