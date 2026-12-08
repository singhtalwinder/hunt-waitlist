import { z } from 'zod'
import { familiesFromTitles, ROLE_FAMILIES, SENIORITIES, type RoleFamily } from '@/lib/engine/classify'
import { familyFromProfile, isNotATitle, profileFromTitle, titleKey, type TitleProfile } from '@/lib/engine/title-profile'
import { currencyForCountry, isCurrency } from '@/lib/currency'
import { regionForCountry } from '@/lib/engine/location'

export const REGIONS = ['us', 'uk', 'eu', 'other'] as const
export const REGION_LABELS: Record<(typeof REGIONS)[number], string> = { us: 'United States', uk: 'United Kingdom', eu: 'Europe', other: 'Rest of world' }
export const WORKPLACE_PREFS = ['remote', 'hybrid', 'onsite'] as const

export const ROLE_FAMILY_LABELS: Record<(typeof ROLE_FAMILIES)[number], string> = {
  engineering: 'Software engineering',
  data: 'Data & analytics',
  ml_ai: 'ML & AI',
  infrastructure: 'Infrastructure & DevOps',
  security: 'Security',
  product: 'Product',
  design: 'Design',
  sales: 'Sales',
  marketing: 'Marketing',
  customer: 'Customer success & support',
  operations: 'Operations',
  people: 'People & recruiting',
  finance: 'Finance',
  legal: 'Legal',
  hardware: 'Hardware & physical engineering',
  science: 'Science & research',
  healthcare: 'Healthcare & clinical',
  social_services: 'Social & community services',
  education: 'Education & training',
  logistics: 'Logistics, driving & warehouse',
  skilled_trades: 'Skilled trades & maintenance',
  retail_hospitality: 'Retail, hospitality & food',
  media: 'Media, writing & creative',
  other: 'Other',
}

export const DIRECTIONS = [
  { id: 'similar', label: "A role similar to what I've done before" },
  { id: 'more-scope', label: 'More scope or responsibility than my last role' },
  { id: 'different', label: 'Something meaningfully different' },
  { id: 'open', label: "I'm open, I want to see what fits" },
] as const

export const STRICTNESS = [
  { id: 'strict', label: "Only roles I'm clearly qualified for" },
  { id: 'mostly-strong', label: 'Mostly strong matches, with a few stretch roles' },
  { id: 'wide', label: "Cast a wider net, I'll decide" },
] as const

export const STRENGTHS = [
  { id: 'building', label: 'Hands-on building or execution' },
  { id: 'problem-solving', label: 'Solving unclear or messy problems' },
  { id: 'coordinating', label: 'Coordinating people, teams, or decisions' },
  { id: 'improving', label: 'Improving quality, systems, or process' },
] as const

export const TRACKS = [
  { id: 'ic', label: "No, I want to stay hands-on (no direct reports)" },
  { id: 'management', label: 'Yes, leading a team is where I want to go' },
  { id: 'either', label: "Open to either, I'll judge by the role" },
] as const

export const WORKPLACE_LABELS: Record<(typeof WORKPLACE_PREFS)[number], string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' }

/**
 * Only things a job description can actually tell us. Company stage and size aren't in a listing, so we don't
 * ask about them. 'early-stage' and 'enterprise' were offered before and are dropped when old data is read.
 */
export const AVOID = [
  { id: 'contract', label: 'Contract or freelance work' },
  { id: 'oncall', label: 'On-call or rota duties' },
  { id: 'travel', label: 'Frequent travel' },
  { id: 'clearance', label: 'Security clearance required' },
  { id: 'finance', label: 'Finance & banking' },
  { id: 'healthcare', label: 'Healthcare' },
  { id: 'crypto', label: 'Crypto & Web3' },
  { id: 'gambling', label: 'Gambling' },
  { id: 'defense', label: 'Defense' },
] as const

export const CAREER_CHANGE = [
  { id: 'same', label: "No, I'm staying in my field" },
  { id: 'adjacent', label: 'Partly: a related field, or a different kind of role in my field' },
  { id: 'switch', label: "Yes, I'm moving into a different field" },
] as const

/**
 * We don't store a company's type yet, so these steer ranking (the model knows most named companies and reads
 * the description) rather than hide jobs.
 */
export const COMPANY_TYPES = [
  { id: 'startup', label: 'Early-stage startups' },
  { id: 'scaleup', label: 'Growth-stage companies (scale-ups)' },
  { id: 'enterprise', label: 'Large companies and multinationals' },
  { id: 'research', label: 'Research labs and academia' },
  { id: 'nonprofit', label: 'Non-profits, public sector and government' },
  { id: 'agency', label: 'Agencies and consultancies' },
] as const

export const RELOCATION = [
  { id: 'no', label: "No, I'd stay in my city or region" },
  { id: 'country', label: 'Yes, anywhere in my country' },
  { id: 'international', label: 'Yes, to another country' },
] as const

export const SPONSORSHIP = [
  { id: 'no', label: "No, I can already work in the countries I'm applying to" },
  { id: 'yes', label: 'Yes, I would need visa sponsorship' },
] as const

export const EMPLOYMENT_TYPES = [
  { id: 'full_time', label: 'Full-time' },
  { id: 'part_time', label: 'Part-time' },
  { id: 'contract', label: 'Contract or freelance' },
  { id: 'internship', label: 'Internship' },
] as const

/**
 * Spoken and written languages offered as chips. Anything not in this list can still be typed.
 * Programming languages belong in skills, not here.
 */
export const LANGUAGES = [
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Mandarin',
  'Cantonese',
  'Arabic',
  'Hindi',
  'Japanese',
  'Korean',
  'Italian',
  'Dutch',
  'Polish',
  'Russian',
  'Turkish',
  'Swedish',
  'Danish',
  'Norwegian',
  'Finnish',
  'Greek',
  'Hebrew',
] as const

export { COUNTRIES, countryLabel } from './countries'

const ids = <T extends readonly { id: string }[]>(list: T) => list.map((o) => o.id) as [T[number]['id'], ...T[number]['id'][]]

/** What the model extracts from a resume. Everything is optional so a sparse resume still parses. */
export const resumeProfileSchema = z.object({
  fullName: z.string().nullable(),
  headline: z.string().describe('One line, e.g. "Backend engineer, 6 years, payments and infrastructure"'),
  summary: z.string().describe('2-3 sentences on what this person does best, in the third person'),
  location: z.string().nullable().describe('City and country if stated'),
  yearsExperience: z.number().nullable().describe('Total years of professional experience'),
  seniority: z.enum(SENIORITIES).describe('Level of their most recent role'),
  roleFamilies: z.array(z.enum(ROLE_FAMILIES)).max(3).describe('The job families they fit, most likely first'),
  skills: z.array(z.string()).max(30).describe('Concrete tools, programming languages and domains, most important first'),
  languages: z
    .array(z.string())
    .max(8)
    .default([])
    .describe('Spoken or written human languages named on the resume, as English names (e.g. English, German). Never programming languages. Empty if the resume does not name any.'),
  desiredSalary: z
    .number()
    .nullable()
    .default(null)
    .describe('Yearly salary they want if the resume states a desired, expected or target figure. Convert monthly to yearly. Null if none is listed. Do not use current or last pay unless the resume says that is what they want.'),
  desiredSalaryCurrency: z
    .string()
    .nullable()
    .default(null)
    .describe('ISO 4217 code for desiredSalary, e.g. USD, GBP, EUR. Null if the resume does not name a currency.'),
  experience: z
    .array(
      z.object({
        title: z.string(),
        company: z.string(),
        start: z.string().nullable().describe('YYYY or YYYY-MM'),
        end: z.string().nullable().describe('YYYY, YYYY-MM, or null if current'),
        highlights: z.array(z.string()).describe('Every distinct achievement or responsibility listed for the role, in the resume order'),
      }),
    ),
  education: z
    .array(
      z.object({
        school: z.string(),
        degree: z.string().nullable(),
        start: z.string().nullable().describe('YYYY or YYYY-MM').default(null),
        end: z.string().nullable().describe('YYYY, YYYY-MM, or null if in progress').default(null),
      }),
    )
    .max(4),
})
export type ResumeProfile = z.infer<typeof resumeProfileSchema>

export const preferencesSchema = z.object({
  /** Derived from `workCountries` when read (see readPreferences); never asked for. Which of our markets they search. */
  regions: z.array(z.enum(REGIONS)).min(1),
  /**
   * Every country whose jobs they could be shown: where they live and would move to (if they want an office) plus the
   * countries whose remote jobs they want. Derived from those answers on save and read (see deriveWorkCountries), so
   * the job search and the "which countries to prepare" demand keep reading one list.
   */
  workCountries: z.array(z.string().trim().min(2).max(5)).default([]),
  /** City, region or state they live in. Tells a job near them from one that means moving (on-site and hybrid only). */
  homePlace: z.string().trim().max(120).nullable().default(null),
  /** Other countries they would move to, when `relocation` is 'international'. */
  relocateCountries: z.array(z.string().trim().min(2).max(5)).default([]),
  /** Countries whose remote jobs they want to see. Empty means their own country. */
  remoteCountries: z.array(z.string().trim().min(2).max(5)).default([]),
  /** No work history yet. The only way past the work-history step without adding a role. */
  freshGraduate: z.boolean().default(false),
  workplaces: z.array(z.enum(WORKPLACE_PREFS)).min(1),
  seniorities: z.array(z.enum(SENIORITIES)),
  roleFamilies: z.array(z.enum(ROLE_FAMILIES)),
  minSalary: z.number().int().positive().nullable(),
  /** ISO 4217 code of the currency `minSalary` is in. Job salaries in other currencies are converted to it. */
  salaryCurrency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).nullable(),
  direction: z.enum(ids(DIRECTIONS)).nullable(),
  strictness: z.enum(ids(STRICTNESS)),
  strengths: z.array(z.enum(ids(STRENGTHS))).max(2),
  /** The job titles or kinds of role they are aiming for. Where they want to go, not where they've been. */
  targetRoles: z.array(z.string().trim().min(1).max(120)).default([]),
  /** Hands-on or leading people: the one career-path choice that shows up in nearly every job title and description. */
  track: z.enum(ids(TRACKS)).nullable().default(null),
  avoid: z.array(z.enum(ids(AVOID))),
  notes: z.string().max(600).describe('Free-text dealbreakers and wishes'),
  /** Whether they're leaving their field. Their kinds of role then come from what they pick, not from their resume. */
  careerChange: z.enum(ids(CAREER_CHANGE)).nullable().default(null),
  /** Organisation types that appeal. Empty means no preference. Steers ranking only. */
  companyTypes: z.array(z.enum(ids(COMPANY_TYPES))).default([]),
  /** ISO country they live in, or 'OTHER'. Needed to tell a local role from one that means moving. */
  homeCountry: z.string().trim().max(5).nullable().default(null),
  /** Whether they would move for an on-site or hybrid job: no (stay in their region), country, or international. */
  relocation: z.enum(ids(RELOCATION)).nullable().default(null),
  sponsorship: z.enum(ids(SPONSORSHIP)).nullable().default(null),
  /** Empty means any. */
  employmentTypes: z.array(z.enum(ids(EMPLOYMENT_TYPES))).default([]),
})
export type Preferences = z.infer<typeof preferencesSchema>

export function emptyProfile(): ResumeProfile {
  return {
    fullName: null,
    headline: '',
    summary: '',
    location: null,
    yearsExperience: null,
    seniority: 'mid',
    roleFamilies: [],
    skills: [],
    languages: [],
    desiredSalary: null,
    desiredSalaryCurrency: null,
    experience: [],
    education: [],
  }
}

export function defaultPreferences(profile?: ResumeProfile | null): Preferences {
  return {
    regions: [...REGIONS],
    workplaces: ['remote', 'hybrid', 'onsite'],
    seniorities: profile ? adjacentSeniorities(profile.seniority) : [],
    roleFamilies: profile?.roleFamilies ?? [],
    minSalary: profile?.desiredSalary ?? null,
    salaryCurrency: profile?.desiredSalaryCurrency ?? null,
    direction: null,
    strictness: 'mostly-strong',
    strengths: [],
    targetRoles: [],
    track: null,
    avoid: [],
    notes: '',
    careerChange: null,
    companyTypes: [],
    homeCountry: null,
    homePlace: null,
    workCountries: [],
    relocateCountries: [],
    remoteCountries: [],
    freshGraduate: false,
    relocation: null,
    sponsorship: null,
    employmentTypes: [],
  }
}

const MANAGEMENT_LEVELS: readonly string[] = ['manager', 'director', 'executive']
export const isManagementLevel = (level: string | null) => !!level && MANAGEMENT_LEVELS.includes(level)

/** Hands-on drops the management rungs; leading a team adds manager and director. Open leaves the levels as they are. */
export function applyTrack(levels: Preferences['seniorities'], track: Preferences['track']): Preferences['seniorities'] {
  if (track === 'ic') return levels.filter((l) => !isManagementLevel(l))
  if (track === 'management' && levels.length) {
    const out = [...levels]
    for (const level of ['manager', 'director'] as const) if (!out.includes(level)) out.push(level)
    return out
  }
  return levels
}

/**
 * Someone moving into a new field usually starts a rung below where their old title would put them, so let that
 * rung through. Only the ladder moves; management levels stay as they are.
 */
export function applyCareerChange(levels: Preferences['seniorities'], change: Preferences['careerChange']): Preferences['seniorities'] {
  if (change !== 'switch' || !levels.length) return levels
  const ladder = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal'] as const
  const lowest = Math.min(...levels.map((l) => ladder.indexOf(l as (typeof ladder)[number])).filter((i) => i >= 0))
  if (!Number.isFinite(lowest) || lowest <= 1) return levels
  const below = ladder[lowest - 1]
  return levels.includes(below) ? levels : [below, ...levels]
}

/** Tools and programming languages that sometimes leak into a "languages spoken" list. */
const NOT_SPOKEN = new Set(
  [
    'python', 'javascript', 'typescript', 'java', 'c', 'c++', 'c#', 'go', 'golang', 'rust', 'ruby', 'php', 'swift',
    'kotlin', 'scala', 'sql', 'r', 'html', 'css', 'bash', 'shell', 'matlab', 'perl', 'haskell', 'lua', 'dart',
    'objective-c', 'assembly', 'vba', 'sas', 'julia', 'elixir', 'clojure', 'groovy', 'fortran', 'cobol',
  ].map((s) => s.toLowerCase()),
)

const LANGUAGE_ALIASES: Record<string, string> = {
  deutsch: 'German',
  francais: 'French',
  français: 'French',
  espanol: 'Spanish',
  español: 'Spanish',
  castellano: 'Spanish',
  portugues: 'Portuguese',
  português: 'Portuguese',
  chinese: 'Mandarin',
  'mandarin chinese': 'Mandarin',
  'cantonese chinese': 'Cantonese',
  nederlands: 'Dutch',
  italiano: 'Italian',
  polski: 'Polish',
  svenska: 'Swedish',
}

function titleCaseLanguage(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part))
    .join(' ')
}

/** English names, no proficiency notes, no programming languages, de-duplicated. */
export function normalizeLanguages(list: readonly string[] | null | undefined, max = 8): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list ?? []) {
    const stripped = raw.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()
    if (!stripped) continue
    const key = stripped.toLowerCase()
    if (NOT_SPOKEN.has(key)) continue
    const named = LANGUAGE_ALIASES[key] ?? titleCaseLanguage(stripped)
    const id = named.toLowerCase()
    if (seen.has(id) || NOT_SPOKEN.has(id)) continue
    seen.add(id)
    out.push(named)
    if (out.length >= max) break
  }
  return out
}

function readSalaryCurrency(raw: string | null | undefined): string | null {
  if (!raw) return null
  const t = raw.trim().toUpperCase()
  if (isCurrency(t)) return t
  if (t === '$' || t === 'US$' || t === 'DOLLAR' || t === 'DOLLARS') return 'USD'
  if (t === '£' || t === 'POUND' || t === 'POUNDS' || t === 'STERLING') return 'GBP'
  if (t === '€' || t === 'EURO' || t === 'EUROS') return 'EUR'
  return null
}

function readDesiredSalary(n: number | null | undefined): number | null {
  if (n == null || !Number.isFinite(n) || n <= 0) return null
  return Math.round(n)
}

/** Cleans LLM or legacy profile extras so matching and onboarding see a stable shape. */
export function normalizeResumeProfile(profile: ResumeProfile): ResumeProfile {
  const desiredSalary = readDesiredSalary(profile.desiredSalary)
  return {
    ...profile,
    languages: normalizeLanguages(profile.languages),
    desiredSalary,
    desiredSalaryCurrency: desiredSalary ? readSalaryCurrency(profile.desiredSalaryCurrency) : null,
  }
}

/** Resume already named spoken languages or a salary target, so onboarding can skip asking. */
export function resumeSupplies(profile: ResumeProfile | null | undefined): { languages: boolean; salary: boolean } {
  return {
    languages: (profile?.languages.length ?? 0) > 0,
    salary: profile?.desiredSalary != null && profile.desiredSalary > 0,
  }
}

/** Ask for languages unless they already picked some or the resume listed them. */
export function onboardingNeedsLanguages(profile: ResumeProfile | null | undefined, chosen: readonly string[]): boolean {
  return chosen.length === 0 && !resumeSupplies(profile).languages
}

/** Ask for a salary floor unless they already set one (including "no minimum") or the resume listed a target. */
export function onboardingNeedsSalary(
  profile: ResumeProfile | null | undefined,
  minSalary: number | null,
  answered: boolean,
): boolean {
  if (answered) return false
  return minSalary == null && !resumeSupplies(profile).salary
}

/** Their level plus one either side: a senior engineer should see staff roles and some mid roles. */
export function adjacentSeniorities(level: (typeof SENIORITIES)[number]): (typeof SENIORITIES)[number][] {
  const ladder = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal'] as const
  const mgmt = ['manager', 'director', 'executive'] as const
  const pick = <T extends readonly string[]>(list: T, i: number) => list.slice(Math.max(0, i - 1), i + 2)
  const li = ladder.indexOf(level as (typeof ladder)[number])
  if (li >= 0) return pick(ladder, li) as (typeof SENIORITIES)[number][]
  const mi = mgmt.indexOf(level as (typeof mgmt)[number])
  return [...pick(mgmt, mi), ...(level === 'manager' ? (['senior', 'staff'] as const) : [])] as (typeof SENIORITIES)[number][]
}

/** Lenient readers for jsonb columns: bad or legacy data falls back to defaults instead of crashing a page. */
export function readProfile(value: unknown): ResumeProfile | null {
  if (!value) return null
  const parsed = resumeProfileSchema.safeParse(value)
  if (parsed.success) return normalizeResumeProfile(parsed.data)
  return normalizeResumeProfile({ ...emptyProfile(), ...(typeof value === 'object' ? (value as Partial<ResumeProfile>) : {}) })
}

/** A brand-new account already holds a blank profile, so "has a profile" has to mean it says something. */
export function hasProfileContent(profile: ResumeProfile | null | undefined): profile is ResumeProfile {
  return !!profile && !!(profile.headline.trim() || profile.summary.trim() || profile.experience.length || profile.education.length || profile.skills.length)
}

type LocationPrefs = Pick<Preferences, 'workplaces' | 'homeCountry' | 'relocation' | 'relocateCountries' | 'remoteCountries'>
const upper = (list: readonly string[]) => [...new Set(list.map((c) => c.trim().toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)))]

export const wantsRemote = (p: Pick<Preferences, 'workplaces'>) => p.workplaces.includes('remote')
/** Hybrid is an office job as far as where they can live goes. */
export const wantsOffice = (p: Pick<Preferences, 'workplaces'>) => p.workplaces.some((w) => w !== 'remote')
const homeIso = (p: Pick<Preferences, 'homeCountry'>) => (p.homeCountry && p.homeCountry !== 'OTHER' ? p.homeCountry.toUpperCase() : null)

/** Countries whose on-site and hybrid jobs they could take: where they live, plus where they would move. */
export function officeCountries(p: LocationPrefs): string[] {
  if (!wantsOffice(p)) return []
  const home = homeIso(p)
  return upper([...(home ? [home] : []), ...(p.relocation === 'international' ? p.relocateCountries : [])])
}

/** Countries whose remote jobs they want. They name them; if they didn't, it is their own country. */
export function remoteCountriesFor(p: LocationPrefs): string[] {
  if (!wantsRemote(p)) return []
  const named = upper(p.remoteCountries)
  const home = homeIso(p)
  return named.length ? named : home ? [home] : []
}

/** Every country either kind of job could come from. This is what the job search and demand read. */
export const deriveWorkCountries = (p: LocationPrefs): string[] => [...new Set([...officeCountries(p), ...remoteCountriesFor(p)])]

/** Markets are where we collect jobs, not a setting. They follow from the countries wanted; with none we search them all. */
function marketsFor(countries: readonly string[]): Preferences['regions'] {
  const markets = [...new Set(countries.map(regionForCountry).filter((r): r is (typeof REGIONS)[number] => !!r))]
  return markets.length ? markets : [...REGIONS]
}

/**
 * Makes what the onboarding and profile screens collected consistent before it is saved: answers that only apply to
 * a kind of job are dropped when they don't want it, the derived country list is rebuilt, and "fresh graduate" does not
 * outlive the first role someone adds.
 */
export function normalizeLocationPreferences(prefs: Preferences, profile: Pick<ResumeProfile, 'location' | 'experience'>): Preferences {
  const office = wantsOffice(prefs)
  const home = homeIso(prefs)
  const next: Preferences = {
    ...prefs,
    homePlace: (prefs.homePlace ?? profile.location ?? '').trim() || null,
    relocation: office ? prefs.relocation : null,
    relocateCountries: office && prefs.relocation === 'international' ? upper(prefs.relocateCountries).filter((c) => c !== home) : [],
    remoteCountries: wantsRemote(prefs) ? upper(prefs.remoteCountries) : [],
    freshGraduate: prefs.freshGraduate && profile.experience.length === 0,
  }
  next.workCountries = deriveWorkCountries(next)
  next.regions = marketsFor(next.workCountries)
  return next
}

export function readPreferences(value: unknown, profile?: ResumeProfile | null): Preferences {
  const base = defaultPreferences(profile)
  if (!value || typeof value !== 'object') return base
  const merged = { ...base, ...(value as Partial<Preferences>) }
  // Preferences saved before there could be several titles hold a single `targetRole` string.
  const legacy = (value as { targetRole?: unknown }).targetRole
  if (!(value as { targetRoles?: unknown }).targetRoles && typeof legacy === 'string' && legacy.trim()) merged.targetRoles = [legacy.trim()]
  if (Array.isArray(merged.targetRoles)) merged.targetRoles = [...new Set(merged.targetRoles.map((t) => String(t).trim()).filter((t) => t && !isNotATitle(t)))]
  if (Array.isArray(merged.avoid)) merged.avoid = merged.avoid.filter((id) => AVOID.some((o) => o.id === id))
  const raw = value as { workCountries?: unknown; remoteCountries?: unknown; relocateCountries?: unknown }
  const home = merged.homeCountry && merged.homeCountry !== 'OTHER' ? merged.homeCountry.toUpperCase() : null
  const clean = (list: unknown): string[] => (Array.isArray(list) ? [...new Set(list.map((c) => String(c).trim().toUpperCase()).filter(Boolean))] : [])
  // Before "where you want to work" was its own question, not relocating meant working where you live.
  if (!Array.isArray(raw.workCountries)) merged.workCountries = (merged.relocation === 'no' || merged.relocation === 'country') && home ? [home] : []
  merged.workCountries = clean(merged.workCountries)
  // Before remote and on-site were asked separately there was one list. It was where they'd take a remote job, and the
  // ones other than home were places they'd move to.
  merged.remoteCountries = Array.isArray(raw.remoteCountries) ? clean(raw.remoteCountries) : merged.workCountries
  if (!Array.isArray(raw.relocateCountries)) merged.relocateCountries = merged.workCountries.filter((c) => c !== home)
  else merged.relocateCountries = clean(raw.relocateCountries)
  if (!merged.relocation && merged.relocateCountries.length && !Array.isArray(raw.relocateCountries)) merged.relocation = 'international'
  if (typeof merged.homePlace === 'string') merged.homePlace = merged.homePlace.trim() || null
  merged.workCountries = deriveWorkCountries(merged)
  // Markets are where we collect jobs, not a setting. They follow from the countries wanted; with none picked we
  // search them all (the country filter then keeps out on-site jobs elsewhere).
  merged.regions = marketsFor(merged.workCountries)
  const parsed = preferencesSchema.safeParse(merged)
  return parsed.success ? parsed.data : base
}

/**
 * Families matching actually filters on: saved prefs, then titles they are aiming for, then history when
 * nothing was saved (skip-resume). A career switch uses the target titles, not the old field.
 */
function familiesFromRoleTitles(titles: readonly string[], labelled?: ReadonlyMap<string, TitleProfile>): RoleFamily[] {
  const out = [...familiesFromTitles(titles)]
  for (const title of titles) {
    const mapped = familyFromProfile(labelled?.get(titleKey(title)) ?? profileFromTitle(title))
    if (mapped && mapped !== 'other' && !out.includes(mapped)) out.push(mapped)
  }
  return out
}

/**
 * Levels matching actually filters on: saved prefs, plus the seniority of titles they are aiming for,
 * plus director when they asked to lead people. Empty still means "any".
 */
export function wantedSeniorities(prefs: Preferences): Preferences['seniorities'] {
  const levels = new Set<Preferences['seniorities'][number]>(prefs.seniorities)
  for (const title of prefs.targetRoles) {
    const s = profileFromTitle(title).seniority
    if (s) levels.add(s)
  }
  if (prefs.track === 'management') {
    levels.add('manager')
    levels.add('director')
  }
  if (prefs.direction === 'more-scope') {
    const ladder = ['intern', 'junior', 'mid', 'senior', 'staff', 'principal'] as const
    const mgmt = ['manager', 'director', 'executive'] as const
    for (const s of [...levels]) {
      const i = ladder.indexOf(s as (typeof ladder)[number])
      if (i >= 0 && i < ladder.length - 1) levels.add(ladder[i + 1])
      const j = mgmt.indexOf(s as (typeof mgmt)[number])
      if (j >= 0 && j < mgmt.length - 1) levels.add(mgmt[j + 1])
    }
  }
  // The track is a hard rule in matching, so the levels the shortlist asks for must agree with it: a management
  // candidate's saved ladder levels (senior, staff…) would only fill the shortlist with jobs matching then drops.
  for (const level of [...levels]) {
    if (prefs.track === 'management' && !isManagementLevel(level)) levels.delete(level)
    if (prefs.track === 'ic' && isManagementLevel(level)) levels.delete(level)
  }
  return [...levels]
}

/** The titles that say what kind of work a candidate does or wants: what they aim for, and their latest roles. */
export function candidateTitles(profile: ResumeProfile, prefs: Pick<Preferences, 'targetRoles'>): string[] {
  const titles = [...prefs.targetRoles, ...profile.experience.slice(0, 3).map((e) => e.title)]
  return [...new Set(titles.map((t) => t.trim()).filter(Boolean))]
}

/** `labelled` is the model's reading of titles the rules could not place (`resolveTitleProfiles`). */
export function wantedRoleFamilies(profile: ResumeProfile, prefs: Preferences, labelled?: ReadonlyMap<string, TitleProfile>): RoleFamily[] {
  const fromTargets = familiesFromRoleTitles(prefs.targetRoles, labelled)
  if (prefs.careerChange === 'switch' && fromTargets.length) return fromTargets
  // Families guessed from the resume are a default, not a choice: a product leader who once shipped code is not after engineering roles.
  if (!prefs.roleFamilies.length && fromTargets.length) return fromTargets
  const listed = prefs.roleFamilies.length ? prefs.roleFamilies : profile.roleFamilies
  const fromHistory = listed.length ? [] : familiesFromRoleTitles(profile.experience.map((e) => e.title), labelled)
  const seen = new Set<RoleFamily>()
  const out: RoleFamily[] = []
  for (const family of [...listed, ...fromTargets, ...fromHistory]) {
    if (family === 'other' || seen.has(family)) continue
    seen.add(family)
    out.push(family)
  }
  return out
}

/** The text a candidate is embedded from; mirrors the job embedding text so cosine distance is meaningful. */
export function candidateEmbeddingText(profile: ResumeProfile, prefs: Preferences): string {
  const families = wantedRoleFamilies(profile, prefs).map((f) => ROLE_FAMILY_LABELS[f])
  const recent = profile.experience.slice(0, 3).map((e) => `${e.title} at ${e.company}${e.highlights.length ? `: ${e.highlights.join('; ')}` : ''}`)
  return [
    profile.headline,
    `Looking for: ${families.join(', ') || 'open'} roles, ${(prefs.seniorities.length ? prefs.seniorities : [profile.seniority]).join('/')} level.`,
    profile.summary,
    profile.skills.length ? `Skills: ${profile.skills.join(', ')}` : '',
    profile.languages.length ? `Languages: ${profile.languages.join(', ')}` : '',
    ...recent,
    prefs.targetRoles.length ? `Aiming for: ${prefs.targetRoles.join(', ')}` : '',
    prefs.direction ? `Direction: ${DIRECTIONS.find((d) => d.id === prefs.direction)?.label}` : '',
    prefs.track ? `Track: ${TRACKS.find((t) => t.id === prefs.track)?.label}` : '',
    prefs.strengths.length ? `Spends time on: ${prefs.strengths.map((s) => STRENGTHS.find((o) => o.id === s)?.label ?? s).join(', ')}` : '',
    prefs.careerChange === 'switch' ? 'Changing career into a new field' : '',
    prefs.companyTypes.length ? `Organisations: ${prefs.companyTypes.map((t) => COMPANY_TYPES.find((o) => o.id === t)?.label ?? t).join(', ')}` : '',
    prefs.notes ? `Wants: ${prefs.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * The currency to show a candidate's salaries in: the one they chose, else the one used in the country they want to
 * work in (when it's just one), else where they live.
 */
export function candidateCurrency(prefs: Pick<Preferences, 'salaryCurrency' | 'homeCountry' | 'workCountries'>): string | null {
  if (prefs.salaryCurrency) return prefs.salaryCurrency
  const home = prefs.homeCountry && prefs.homeCountry !== 'OTHER' ? prefs.homeCountry : null
  const country = prefs.workCountries.length === 1 ? prefs.workCountries[0] : home
  return country ? currencyForCountry(country) : null
}
