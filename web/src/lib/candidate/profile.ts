import { z } from 'zod'
import { ROLE_FAMILIES, SENIORITIES } from '@/lib/engine/classify'

export const REGIONS = ['us', 'uk', 'eu'] as const
export const REGION_LABELS: Record<(typeof REGIONS)[number], string> = { us: 'United States', uk: 'United Kingdom', eu: 'Europe' }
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
  skills: z.array(z.string()).max(30).describe('Concrete tools, languages and domains, most important first'),
  experience: z
    .array(
      z.object({
        title: z.string(),
        company: z.string(),
        start: z.string().nullable().describe('YYYY or YYYY-MM'),
        end: z.string().nullable().describe('YYYY, YYYY-MM, or null if current'),
        highlights: z.array(z.string()).max(4),
      }),
    )
    .max(8),
  education: z.array(z.object({ school: z.string(), degree: z.string().nullable() })).max(4),
})
export type ResumeProfile = z.infer<typeof resumeProfileSchema>

export const preferencesSchema = z.object({
  regions: z.array(z.enum(REGIONS)).min(1),
  workplaces: z.array(z.enum(WORKPLACE_PREFS)).min(1),
  seniorities: z.array(z.enum(SENIORITIES)),
  roleFamilies: z.array(z.enum(ROLE_FAMILIES)),
  minSalary: z.number().int().positive().nullable(),
  salaryCurrency: z.enum(['USD', 'GBP', 'EUR']).nullable(),
  direction: z.enum(ids(DIRECTIONS)).nullable(),
  strictness: z.enum(ids(STRICTNESS)),
  strengths: z.array(z.enum(ids(STRENGTHS))).max(2),
  /** The job title or kind of role they are aiming for, in their words. Where they want to go, not where they've been. */
  targetRole: z.string().trim().max(120).default(''),
  /** Hands-on or leading people: the one career-path choice that shows up in nearly every job title and description. */
  track: z.enum(ids(TRACKS)).nullable().default(null),
  avoid: z.array(z.enum(ids(AVOID))),
  notes: z.string().max(600).describe('Free-text dealbreakers and wishes'),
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
    experience: [],
    education: [],
  }
}

export function defaultPreferences(profile?: ResumeProfile | null): Preferences {
  return {
    regions: ['us', 'uk', 'eu'],
    workplaces: ['remote', 'hybrid', 'onsite'],
    seniorities: profile ? adjacentSeniorities(profile.seniority) : [],
    roleFamilies: profile?.roleFamilies ?? [],
    minSalary: null,
    salaryCurrency: null,
    direction: null,
    strictness: 'mostly-strong',
    strengths: [],
    targetRole: '',
    track: null,
    avoid: [],
    notes: '',
  }
}

const MANAGEMENT_LEVELS: readonly string[] = ['manager', 'director', 'executive']
export const isManagementLevel = (level: string | null) => !!level && MANAGEMENT_LEVELS.includes(level)

/** Hands-on drops the management rungs; leading a team adds the first one. Open leaves the levels as they are. */
export function applyTrack(levels: Preferences['seniorities'], track: Preferences['track']): Preferences['seniorities'] {
  if (track === 'ic') return levels.filter((l) => !isManagementLevel(l))
  if (track === 'management' && levels.length && !levels.includes('manager')) return [...levels, 'manager']
  return levels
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
  if (parsed.success) return parsed.data
  return { ...emptyProfile(), ...(typeof value === 'object' ? (value as Partial<ResumeProfile>) : {}) }
}

export function readPreferences(value: unknown, profile?: ResumeProfile | null): Preferences {
  const base = defaultPreferences(profile)
  if (!value || typeof value !== 'object') return base
  const merged = { ...base, ...(value as Partial<Preferences>) }
  if (Array.isArray(merged.avoid)) merged.avoid = merged.avoid.filter((id) => AVOID.some((o) => o.id === id))
  const parsed = preferencesSchema.safeParse(merged)
  return parsed.success ? parsed.data : base
}

/** The text a candidate is embedded from; mirrors the job embedding text so cosine distance is meaningful. */
export function candidateEmbeddingText(profile: ResumeProfile, prefs: Preferences): string {
  const families = (prefs.roleFamilies.length ? prefs.roleFamilies : profile.roleFamilies).map((f) => ROLE_FAMILY_LABELS[f])
  const recent = profile.experience.slice(0, 3).map((e) => `${e.title} at ${e.company}${e.highlights.length ? `: ${e.highlights.join('; ')}` : ''}`)
  return [
    profile.headline,
    `Looking for: ${families.join(', ') || 'open'} roles, ${(prefs.seniorities.length ? prefs.seniorities : [profile.seniority]).join('/')} level.`,
    profile.summary,
    profile.skills.length ? `Skills: ${profile.skills.join(', ')}` : '',
    ...recent,
    prefs.targetRole ? `Aiming for: ${prefs.targetRole}` : '',
    prefs.notes ? `Wants: ${prefs.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
