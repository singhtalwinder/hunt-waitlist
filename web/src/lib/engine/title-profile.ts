/**
 * What a job title says about the work, in three layers that each know how sure they are.
 *
 *   1. `profileFromTitle`   cheap rules. Only `high` when a word we know names the function, the shape or the scope.
 *   2. `title_profiles`     the model's reading of titles the rules could not place (see `titles/label.ts`), cached
 *                           per title, in any language.
 *   3. `job_facts`          the posting itself, which wins when it exists (applied in `match/score.ts`).
 *
 * The rule that matters most: a title nobody understood is *unknown*, not "other" and not "operations". Matching
 * only drops a job on a confident mismatch; an unknown title goes on to the vector shortlist and the ranker.
 */
import { IC_MANAGER, roleFamilyFromTitle, seniorityFromTitle, type RoleFamily, type Seniority } from './classify'

/**
 * Words people type into "titles you're aiming for" that describe the arrangement, not the job: "Remote", "Full time".
 * A target like that says nothing about the work and would only widen the search, so it is not kept.
 */
const NOT_A_TITLE =
  /^(remote|hybrid|on-?site|anywhere|worldwide|global|flexible|full[- ]?time|part[- ]?time|contract(or)?|freelance|temp(orary)?|permanent|job|jobs|work|any|anything|other|others|n\/?a|none|nothing|tbd|idk|open|all|not sure)(\s+(job|jobs|work|role|roles|position|positions))?$/i

export function isNotATitle(title: string): boolean {
  const t = title.trim()
  return t.length < 2 || !/[a-z\u00c0-\uffff]/i.test(t) || NOT_A_TITLE.test(t)
}

const MANAGEMENT: readonly Seniority[] = ['manager', 'director', 'executive']
const isManagement = (level: Seniority | null) => !!level && MANAGEMENT.includes(level)

export const ROLE_SHAPES = ['ic', 'function_manager', 'generalist', 'functional_exec'] as const

/**
 * How the role is shaped, from the title's structure rather than a list of job names.
 *
 * - ic: hands-on individual contributor
 * - function_manager: leads people within one function (Head of Ops, Engineering Manager)
 * - generalist: runs a whole site, country, region or business, not one function (GM, Country Manager, MD, CEO)
 * - functional_exec: the C-level of one function (CTO, CPO, CMO, CFO)
 */
export type RoleShape = (typeof ROLE_SHAPES)[number]

export type TitleConfidence = 'high' | 'low'

export interface TitleProfile {
  family: RoleFamily
  shape: RoleShape
  seniority: Seniority | null
  /** `low` means nothing recognised the title. Family and shape are then a guess and must not rule a job in or out. */
  confidence: TitleConfidence
}

/** Families that require a specialist craft, not transferable P&L leadership. */
export const SPECIALIST_FAMILIES = new Set<RoleFamily>(['engineering', 'data', 'ml_ai', 'infrastructure', 'security', 'hardware', 'science', 'healthcare', 'legal'])

/**
 * The text a title is judged from: gender tags, requisition codes and bracketed campaign labels removed.
 * "Quality Control Manager:in (w/m/d)" and "Branch Manager_BRANCH BANKING_0125_8164_1011737" are what job boards send.
 */
export function cleanTitle(raw: string): string {
  return raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(?\b[mwfdxhn]\s*[/|]\s*[mwfdxhn](?:\s*[/|]\s*[mwfdxhn])?\b\)?/gi, ' ')
    .replace(/:in\b|\*/gi, ' ')
    .replace(/_/g, ' ')
    .replace(/\b[\w-]*\d{4,}[\w-]*\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
}

/** Cache key for `title_profiles`. Must stay in step with the SQL in `titles_needing_profile`. */
export const titleKey = (raw: string): string => raw.trim().toLowerCase()

function expandAbbreviations(title: string): string {
  let t = title.replace(/\b(sr|snr)\.?(?=\s|$|,)/gi, 'senior').replace(/\bjr\.?(?=\s|$|,)/gi, 'junior')
  t = t.replace(/\bsvp\b/gi, 'senior vice president').replace(/\bevp\b/gi, 'executive vice president')
  t = t.replace(/\bvp\b/gi, 'vice president').replace(/\bgm\b/gi, 'general manager')
  t = t.replace(/\bhod\b/gi, 'head of')
  // "MD" is Managing Director unless the title is clearly medical.
  if (!/\b(doctor|medicine|medical|physician|nhs|clinic|clinical|health)\b/i.test(t)) t = t.replace(/\bmd\b/gi, 'managing director')
  return t.replace(/&/g, ' and ')
}

/** C-level of one function. CEO and COO run the whole business, so they are generalist. */
const FUNCTIONAL_EXEC =
  /\b(cto|cpo|cfo|cmo|ciso|cio|chief (technology|technical|product|financial|marketing|information|data|revenue|people|security|legal|compliance) officer|vice president of engineering)\b/i

/** The title *is* the top job. A mention ("Assistant to the CEO", "CEO Office") is not. */
const MENTIONS_CEO =
  /\b(to|of|for|under|office|assistant|aide|intern|advisor|adviser|chief of staff|support)\b[^,]*\b(ceo|coo|chief executive|chief operating|general manager|managing director)\b|\b(ceo|coo)\b\s+(office|assistant|staff)/i
const TOP_JOB = /\b(ceo|coo|chief executive officer|chief operating officer|general manager|managing director|managing partner|country manager|country head|country director)\b/i

/**
 * Whole-site or whole-region scope. Alongside a manager/director word and no named function, this is the
 * Country Manager / City Manager / Regional Director cluster without listing each title.
 */
const SCOPE_WORD = '(?:country|city|regional|region|area|district|territory|cluster|zone|site|branch|general)'
const LEADER_WORD = '(?:managers?|directors?|head|vice presidents?|president|chief|supervisors?|superintendents?)'
const LEADER = new RegExp(`\\b${LEADER_WORD}\\b`, 'i')
/** The scope word sits right beside the leader word, in the part of the title before any "– location" tail. */
const SCOPE_LEADER = new RegExp(`\\b${SCOPE_WORD}\\b(?:\\s+\\w+)?\\s+${LEADER_WORD}\\b|\\b${LEADER_WORD}\\s+(?:of\\s+)?${SCOPE_WORD}\\b`, 'i')
const headOf = (text: string) => text.split(/\s[-–—|]\s|,|\(|\//)[0]

/**
 * Words that name a function when the main rules do not. These are weaker than a rule hit, so they only inform a
 * `low` confidence guess: the model still gets to read the title.
 */
const FUNCTION_HINTS: [RegExp, RoleFamily][] = [
  [/\b(commercial|revenue|go[- ]to[- ]market|gtm|partnerships?)\b/i, 'sales'],
  [/\b(community|campaign|brand|growth|communications|pr)\b/i, 'marketing'],
  [/\b(people|talent|recruit\w*|human resources|hr|l and d)\b/i, 'people'],
  [/\b(finance|financial|accounting|fp and a|treasury|controller)\b/i, 'finance'],
  [/\b(legal|counsel|compliance|regulatory|privacy)\b/i, 'legal'],
  [/\b(product|program)\b/i, 'product'],
  [/\b(design|ux|ui)\b/i, 'design'],
  [/\b(customer|support|success|implementation)\b/i, 'customer'],
  [/\b(engineering|software|technical|technology|platform|infrastructure|devops)\b/i, 'engineering'],
  [/\b(data|analytics|bi)\b/i, 'data'],
  [/\b(security|infosec|appsec)\b/i, 'security'],
  [/\b(operations|ops|supply chain|procurement|logistics|strategy|transformation|enablement|planning|purchasing|sourcing)\b/i, 'operations'],
]

function hintFamily(text: string): RoleFamily {
  for (const [re, family] of FUNCTION_HINTS) if (re.test(text)) return family
  return 'other'
}

/** Rule reading of one title. Fast, free, any call site. `familyOverride` is a stored family from an earlier reading. */
export function profileFromTitle(title: string, familyOverride?: string | null): TitleProfile {
  const text = expandAbbreviations(cleanTitle(title))
  const seniority = seniorityFromTitle(text)
  const fromWords = roleFamilyFromTitle(text)
  const stored = familyOverride && familyOverride !== 'other' ? (familyOverride as RoleFamily) : null

  if (FUNCTIONAL_EXEC.test(text)) {
    return { family: stored ?? (fromWords !== 'other' ? fromWords : hintFamily(text)), shape: 'functional_exec', seniority: seniority ?? 'executive', confidence: 'high' }
  }
  const topJob = TOP_JOB.test(text) && !MENTIONS_CEO.test(text)
  if (topJob) return { family: 'other', shape: 'generalist', seniority: seniority ?? 'executive', confidence: 'high' }

  const leader = isManagement(seniority) || LEADER.test(text)
  const icManager = IC_MANAGER.test(text)
  const family = stored ?? (fromWords !== 'other' ? fromWords : null)

  if (family) {
    return { family, shape: leader && !icManager ? 'function_manager' : 'ic', seniority, confidence: 'high' }
  }
  // No function named. Scope plus a leader word is evidence of running a whole place; a leader word alone is not.
  if (leader && !icManager && SCOPE_LEADER.test(headOf(text))) return { family: 'other', shape: 'generalist', seniority, confidence: 'high' }

  const hint = hintFamily(text)
  return { family: hint, shape: leader && !icManager ? 'function_manager' : 'ic', seniority, confidence: 'low' }
}

/** What a generalist role is searched under: running a site or country is operational leadership. */
export function familyFromProfile(profile: TitleProfile): RoleFamily | null {
  if (profile.confidence === 'low') return null
  if (profile.shape === 'generalist') return 'operations'
  return profile.family === 'other' ? null : profile.family
}

export function profilesFromTitles(titles: readonly string[]): TitleProfile[] {
  return titles.filter((t) => t.trim()).map((t) => profileFromTitle(t))
}

/** The family a stored `jobs.role_family` should hold for a rule reading: only what the rules are sure of. */
export function storedFamily(profile: TitleProfile): RoleFamily {
  return familyFromProfile(profile) ?? 'other'
}

/**
 * Whether a job belongs with the titles someone is aiming for. Unknown on either side never rules a job out.
 * Management in the same function fits; a generalist (GM, Country Manager) fits operations leadership; a
 * functional exec (CTO) only fits the same function, because that skillset does not transfer.
 */
export function titlesCompatible(job: TitleProfile, targets: readonly TitleProfile[]): boolean {
  if (job.confidence === 'low') return true
  const known = targets.filter((t) => t.confidence === 'high')
  if (!known.length) return true
  return known.some((want) => pairCompatible(job, want))
}

function pairCompatible(job: TitleProfile, want: TitleProfile): boolean {
  if (job.shape === 'functional_exec' || want.shape === 'functional_exec') {
    return job.shape === 'functional_exec' && want.shape === 'functional_exec' && job.family === want.family
  }
  if (job.shape === 'ic' || want.shape === 'ic') {
    return job.shape === 'ic' && want.shape === 'ic' && sameFunction(job, want)
  }
  if (job.shape === 'generalist' && want.shape === 'generalist') return true
  // A GM / country manager fits operations leadership, not a named specialist function (Head of Marketing, VP Sales).
  if (job.shape === 'generalist') return want.family === 'operations'
  if (want.shape === 'generalist') return job.family === 'operations'
  return sameFunction(job, want)
}

function sameFunction(a: TitleProfile, b: TitleProfile): boolean {
  if (a.family === 'other' || b.family === 'other') return a.shape === b.shape
  return a.family === b.family
}

/** Specialist craft the posting requires that a generalist manager would not have. */
export function specialistFamily(job: { family: RoleFamily }): RoleFamily | null {
  return SPECIALIST_FAMILIES.has(job.family) ? job.family : null
}

/**
 * Programming / infrastructure skill names. Excel, SQL, Salesforce and similar office tools are left out —
 * those show up on operations postings and are not a specialist craft.
 */
const CRAFT_SKILLS = new Set(
  [
    'TypeScript', 'JavaScript', 'Python', 'Java', 'Kotlin', 'Swift', 'Go', 'Rust', 'C++', 'C#', '.NET',
    'Ruby', 'Rails', 'PHP', 'Scala', 'Elixir', 'Haskell', 'Clojure',
    'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Elasticsearch', 'Kafka', 'RabbitMQ', 'GraphQL', 'gRPC',
    'React', 'React Native', 'Next.js', 'Vue', 'Angular', 'Svelte', 'Node.js', 'Django', 'Flask', 'FastAPI', 'Spring',
    'Flutter', 'iOS', 'Android', 'AWS', 'GCP', 'Azure', 'Kubernetes', 'Docker', 'Terraform', 'Ansible', 'Linux',
    'Spark', 'Airflow', 'dbt', 'Snowflake', 'BigQuery', 'Databricks', 'Pandas', 'NumPy', 'PyTorch', 'TensorFlow',
    'scikit-learn', 'LLMs', 'RAG', 'Machine Learning', 'Computer Vision', 'NLP',
    'Microservices', 'Distributed Systems', 'Solidity', 'Unity', 'Unreal', 'Embedded C', 'FPGA', 'Verilog', 'MATLAB',
  ].map((s) => s.toLowerCase()),
)

function craftSkills(names: readonly string[] | null | undefined): string[] {
  return (names ?? []).filter((s) => CRAFT_SKILLS.has(s.toLowerCase()))
}

/**
 * Whether the candidate has the craft a posting actually needs.
 * Specialist families (engineering, data, …) never match a generalist/ops profile unless they share a required skill.
 * An operations job that lists Python as required still needs that skill; one that lists none still passes.
 * Only applied to a job whose family we are sure of.
 */
export function skillsetFits(
  job: { family: RoleFamily; requiredSkills?: readonly string[] | null },
  candidate: { families?: readonly string[] | null; skills?: readonly string[] | null },
): boolean {
  const families = candidate.families ?? []
  const have = new Set((candidate.skills ?? []).map((s) => s.toLowerCase()))
  const requiredCraft = craftSkills(job.requiredSkills)
  const specialist = specialistFamily(job)

  if (specialist) {
    if (families.includes(specialist)) return true
    return requiredCraft.length > 0 && requiredCraft.some((s) => have.has(s.toLowerCase()))
  }
  if (!requiredCraft.length) return true
  if (families.some((f) => SPECIALIST_FAMILIES.has(f as RoleFamily))) return true
  return requiredCraft.some((s) => have.has(s.toLowerCase()))
}
