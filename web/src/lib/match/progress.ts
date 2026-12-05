/**
 * What the "finding your matches" screen shows. The stages mirror `matchCandidate`, and the counts are the ones that run
 * really had at each point, so the screen narrates the actual process of elimination rather than a made-up timer.
 * Nothing here touches the database, so client components can import it.
 */
import { countryLabel } from '@/lib/candidate/countries'
import {
  AVOID,
  EMPLOYMENT_TYPES,
  ROLE_FAMILY_LABELS,
  WORKPLACE_LABELS,
  WORKPLACE_PREFS,
  type Preferences,
  type ResumeProfile,
} from '@/lib/candidate/profile'

export const MATCH_STAGES = ['profile', 'search', 'read', 'rules', 'rank', 'write'] as const
export type MatchStage = (typeof MATCH_STAGES)[number] | 'done'

/** Only where the run is. Counts are deliberately left out: a small number reads as failure, so the screen never shows one. */
export interface MatchProgress {
  stage: MatchStage
}

/** A progress row older than this belongs to a run that died, not to the one under way. */
export const PROGRESS_FRESH_MS = 300_000

/** The progress to show, or null when there is none for the run under way (a finished run's row is history). */
export function currentProgress(row: { progress: unknown; updated_at: string } | null | undefined, now = Date.now()): MatchProgress | null {
  if (!row || !row.progress || typeof row.progress !== 'object') return null
  const p = row.progress as Partial<MatchProgress>
  if (!p.stage || p.stage === 'done' || !(MATCH_STAGES as readonly string[]).includes(p.stage)) return null
  if (now - new Date(row.updated_at).getTime() > PROGRESS_FRESH_MS) return null
  return p as MatchProgress
}

/** 0 to 1 for the bar. Each stage owns an equal slice, and the current one counts as half done. */
export function progressFraction(progress: MatchProgress | null): number {
  const i = progress ? MATCH_STAGES.indexOf(progress.stage as (typeof MATCH_STAGES)[number]) : -1
  return Math.min(0.97, (Math.max(i, 0) + 0.5) / MATCH_STAGES.length)
}

export interface MatchCriteria {
  /** What the search itself holds every job to. */
  search: string[]
  /** What each posting that comes back is then checked against. */
  rules: string[]
}

const list = (items: string[], max = 3) => (items.length > max ? `${items.slice(0, max).join(', ')} +${items.length - max}` : items.join(', '))

function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString('en')}`
  }
}

/** The person's own answers, worded as the checks they turn into. Only what they actually set is listed. */
export function matchCriteria(prefs: Preferences, profile: ResumeProfile | null): MatchCriteria {
  const search: string[] = []
  const rules: string[] = []

  const countries = prefs.workCountries.map((c) => countryLabel(c) ?? c)
  search.push(countries.length ? `In ${list(countries)}` : 'Anywhere we cover')

  if (prefs.workplaces.length < WORKPLACE_PREFS.length) search.push(list(prefs.workplaces.map((w) => WORKPLACE_LABELS[w]), 3).replace(/, /g, ' or '))

  const roles = prefs.targetRoles.length ? prefs.targetRoles : prefs.roleFamilies.map((f) => ROLE_FAMILY_LABELS[f])
  if (roles.length) search.push(list(roles, 2))

  if (prefs.seniorities.length) search.push(list(prefs.seniorities.map((s) => s[0].toUpperCase() + s.slice(1)), 3))

  if (prefs.employmentTypes.length) {
    search.push(list(prefs.employmentTypes.map((t) => EMPLOYMENT_TYPES.find((o) => o.id === t)?.label ?? t), 3))
  }

  if (profile?.languages.length) search.push(`Written in ${list(profile.languages, 3)}`)

  if (prefs.track === 'ic') rules.push('No people-management roles')
  if (prefs.track === 'management') rules.push('Roles that lead a team')

  const years = profile?.yearsExperience
  if (years != null) rules.push(`Doesn't demand far more than your ${years} ${years === 1 ? 'year' : 'years'}`)

  if (prefs.minSalary && prefs.salaryCurrency) rules.push(`Pays ${money(prefs.minSalary, prefs.salaryCurrency)} or more`)

  for (const id of prefs.avoid) {
    const label = AVOID.find((o) => o.id === id)?.label
    if (label) rules.push(`Not: ${label.toLowerCase()}`)
  }

  if (prefs.sponsorship === 'yes') rules.push('Offers visa sponsorship')
  rules.push('Repeat listings merged into one')

  return { search, rules }
}

export type StepState = 'done' | 'active' | 'pending'

export interface MatchStep {
  id: (typeof MATCH_STAGES)[number]
  title: string
  state: StepState
  /** One line of commentary: what is happening, or what it found. */
  note: string
  /** The person's own criteria that this step applied. */
  chips?: string[]
}

/**
 * The steps with their commentary for where the run is. With no progress yet (queued, or the very first moments of the
 * run) the first step is the active one. The commentary says what is being done, never how many.
 */
export function buildSteps(progress: MatchProgress | null, criteria: MatchCriteria): MatchStep[] {
  const at = Math.max(0, progress ? MATCH_STAGES.indexOf(progress.stage as (typeof MATCH_STAGES)[number]) : 0)
  const state = (i: number): StepState => (i < at ? 'done' : i === at ? 'active' : 'pending')
  const steps: MatchStep[] = [
    {
      id: 'profile',
      title: 'Reading your profile',
      state: state(0),
      note: at === 0 ? 'Working out what kind of work you are after, and where you would be strongest.' : 'Got a clear picture of your experience and what you are looking for.',
    },
    {
      id: 'search',
      title: 'Searching open roles',
      state: state(1),
      note:
        at < 1
          ? 'Then we search every open role we hold.'
          : at === 1
            ? 'Looking through every open role for the ones closest to your profile, and skipping any that miss the basics.'
            : 'Found the roles closest to your profile that fit how and where you want to work.',
      chips: at >= 1 ? criteria.search : undefined,
    },
    {
      id: 'read',
      title: 'Reading the fine print',
      state: state(2),
      note:
        at < 2
          ? 'Next, the details inside each posting.'
          : at === 2
            ? 'Opening the postings to check language, experience and visa requirements.'
            : 'Checked each posting for language, experience and visa requirements.',
    },
    {
      id: 'rules',
      title: 'Applying your dealbreakers',
      state: state(3),
      note:
        at < 3
          ? 'Then your dealbreakers, one by one.'
          : at === 3
            ? 'Checking each posting against your dealbreakers and merging repeat listings.'
            : 'Kept only the roles that respect your dealbreakers.',
      chips: at >= 3 ? criteria.rules : undefined,
    },
    {
      id: 'rank',
      title: 'Judging the best fits',
      state: state(4),
      note:
        at < 4
          ? 'The strongest candidates are read closely, side by side with your profile.'
          : at === 4
            ? 'Reading the strongest roles against your experience and scoring how well each fits.'
            : 'Scored the strongest roles against your experience.',
    },
    {
      id: 'write',
      title: 'Writing why each one fits',
      state: state(5),
      note: at < 5 ? 'Last, a plain-English reason for each match.' : 'Spelling out why each role suits you, and what might be a stretch.',
    },
  ]
  return steps
}
