/**
 * Candidate-versus-posting checks that come from what a job says in its text (`job_facts`): the languages it
 * requires, the time zone a remote role is tied to, and whether it sponsors visas. Remote hours also come from the
 * countries the listing names, so a San Francisco role is not a strong match for someone in Hong Kong even when the posting
 * never wrote "Pacific time". A posting that doesn't say anything never excludes anyone: an unknown is not a mismatch.
 */
import type { TitleProfile } from '@/lib/engine/title-profile'
import { canonicalLanguage, canonicalLanguages, languagesIn } from '@/lib/languages'
import { timezoneFor } from '@/lib/time/local'
import { placesIn } from './place'

/** The slice of `job_facts` matching reads. */
export interface JobSignals {
  /** Languages the posting requires (not the optional ones), canonical lowercase names. */
  languages: string[] | null
  timezone_limit: string | null
  visa_sponsorship: string | null
  role_family?: string | null
  seniority?: string | null
  confidence?: string | null
  /** Minimum years the posting asks for. Missing until the job has been read. */
  years_min?: number | null
  /** The most years the posting asks for, when it gives a range. */
  years_max?: number | null
  /** Must-have skills from the posting. Empty until the job has been read. */
  required_skills?: string[] | null
  clearance?: string | null
  travel?: string | null
  on_call?: boolean | null
  manages_people?: boolean | null
  nice_skills?: string[] | null
  /** Lowest education the posting asks for: high_school, vocational, bachelors, masters or phd. */
  education?: string | null
  /** The reader's one-paragraph summary of the posting. */
  summary?: string | null
}

export interface CandidateSignals {
  /** Canonical names of the languages the candidate speaks. Empty when they never said. */
  languages: string[]
  homeCountry: string | null
  needsSponsorship: boolean
  /** UTC offset range, in hours, of where they live. null when unknown. */
  utcRange: [number, number] | null
  /** Total years of professional experience. null when they never said. */
  yearsExperience: number | null
  /** Canonical skill names from the resume. Used to gate specialist craft a posting requires. */
  skills?: string[]
  /** The states or provinces where they live, when we can place where they said. Empty turns the on-site location check off. */
  homePlaces?: string[]
  /** Whether they would move for an office job. null: they never said. */
  relocation?: 'no' | 'country' | 'international' | null
  /** Lowercased resume text (skills, titles, achievements, degrees) that required credentials and skills are looked up in. */
  evidence?: string
  /** Role families matching is considering for this person. */
  families?: string[]
  /** How each title they aim for reads (rules, or the model's label). Missing means "read them from the words". */
  targetProfiles?: TitleProfile[]
}

// ---- time zones ------------------------------------------------------------------------------------------------

/**
 * Countries wide enough that one offset would mislead. Anything not listed uses the single zone from `timezoneFor`.
 * Russia and Kazakhstan are left out: their span is too wide to say anything useful.
 */
const SPAN: Record<string, [number, number]> = {
  US: [-8, -5], CA: [-8, -3.5], MX: [-8, -5], BR: [-5, -3], AU: [8, 11], ID: [7, 9], CL: [-4, -3], AR: [-3, -3],
}
const UNKNOWN_SPAN = new Set(['RU', 'KZ'])

/** Current UTC offset of an IANA zone, in hours. */
export function utcOffsetHours(timeZone: string, now = new Date()): number | null {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value ?? ''
    if (name === 'GMT') return 0
    const m = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
    if (!m) return null
    return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3] ?? 0) / 60)
  } catch {
    return null
  }
}

/** Where a candidate lives, as a UTC offset range. Only their stated home country counts, never a guess from regions. */
export function candidateUtcRange(homeCountry: string | null | undefined, now = new Date()): [number, number] | null {
  const country = (homeCountry ?? '').trim().toUpperCase()
  if (!country || UNKNOWN_SPAN.has(country)) return null
  if (SPAN[country]) return SPAN[country]
  const zone = timezoneFor({ homeCountry: country })
  const offset = zone ? utcOffsetHours(zone, now) : null
  return offset === null ? null : [offset, offset]
}

interface Zone {
  /** Names written out ("Pacific time"): case-insensitive. */
  words: RegExp | null
  /** Abbreviations ("PST"): case-sensitive, because "est", "cet" and "ist" are ordinary words in other languages. */
  abbr: RegExp | null
  lo: number
  hi: number
}
const zone = (words: string | null, abbr: string | null, lo: number, hi: number): Zone => ({
  words: words ? new RegExp(words, 'gi') : null,
  abbr: abbr ? new RegExp(`\\b(?:${abbr})\\b`, 'g') : null,
  lo,
  hi,
})

/**
 * Time zones as people write them in a posting, each as the UTC offset range it covers (daylight saving widens it by an
 * hour). Specific zones come before broad ones, and each match is blanked out of the text before the next zone is
 * tried, so "Eastern Europe" isn't also read as US Eastern.
 */
const NAMED_ZONES: Zone[] = [
  zone('\\beastern europe(?:an)?(?: time)?\\b', 'EET|EEST', 2, 3),
  zone('\\bcentral europe(?:an)?(?: time)?\\b', 'CET|CEST', 1, 2),
  zone('\\bsouth(?:-| )?east asia(?:n)?\\b|\\bSEA (?:time|hours|timezone)', null, 7, 9),
  zone('\\bmiddle east\\b|\\bgulf (?:time|region|hours)|\\buae time\\b', 'GST', 3, 4),
  zone('\\baustralian? (?:eastern|time|hours)', 'AEST|AEDT', 10, 11),
  zone('\\bnew zealand (?:time|hours)', 'NZST|NZDT', 12, 13),
  zone('\\banz (?:time|hours)', 'ANZ', 10, 13),
  zone('\\bpacific (?:time|standard|daylight)\\b|\\bus pacific\\b|\\bwest coast\\b', 'PST|PDT', -8, -7),
  zone('\\bmountain (?:time|standard|daylight)\\b|\\bus mountain\\b', 'MST|MDT', -7, -6),
  zone('\\bcentral (?:time|standard|daylight)\\b|\\bus central\\b', 'CST|CDT', -6, -5),
  zone('\\beastern (?:time|standard|daylight)\\b|\\bus eastern\\b|\\beast coast\\b', 'EST|EDT', -5, -4),
  zone('\\bus time ?zones?\\b|\\bus hours\\b|\\bnorth america(?:n)?\\b|\\bu\\.s\\. (?:time|hours)|\\bamericas\\b', null, -8, -4),
  zone('\\blatam\\b|\\blatin america(?:n)?\\b', null, -6, -3),
  zone('\\bemea\\b', null, 0, 4),
  zone('\\beurop(?:e|ean)\\b|\\beu (?:hours|time)', null, 0, 3),
  zone('\\buk (?:time|hours)|\\bbritish (?:summer )?time\\b|\\bwest(?:ern)? europe(?:an)? time\\b', 'GMT|BST', 0, 1),
  zone('\\bindia(?:n)? (?:standard )?(?:time|hours)', 'IST', 5.5, 5.5),
  zone('\\bsingapore (?:time|hours)|\\bhong kong (?:time|hours)|\\bphilippine time\\b|\\bchina (?:standard )?time\\b', 'SGT|HKT|PHT', 8, 8),
  zone('\\bjapan(?:ese)? (?:standard )?time\\b|\\bkorea(?:n)? (?:standard )?time\\b', 'JST|KST', 9, 9),
  zone('\\bapac\\b|\\basia[- ]pacific\\b|\\basian? (?:time ?zones?|hours)', null, 5.5, 13),
]

/** "CST" is China Standard Time in a posting that is about Asia. */
const ASIA_CONTEXT = /\b(?:china|chinese|beijing|shanghai|taipei|taiwan|singapore|asia|apac)\b/i

/**
 * The UTC offset range a "timezone_limit" text ties a role to, or null when it names no zone we recognise (then it
 * excludes no one). Several zones give the range that spans them all.
 */
export function parseTimezoneLimit(text: string | null | undefined): [number, number] | null {
  if (!text) return null
  let rest = ASIA_CONTEXT.test(text) ? text.replace(/\bCST\b/g, ' ') : text
  let lo = Infinity
  let hi = -Infinity
  const add = (a: number, b: number) => {
    lo = Math.min(lo, a)
    hi = Math.max(hi, b)
  }
  // Explicit offsets: "UTC+8", "GMT-5 to GMT-8", "UTC+5:30".
  const OFFSET = /\b(?:UTC|GMT)\s*([+\-\u2212])\s*(\d{1,2})(?::?(\d{2}))?/g
  for (const m of rest.matchAll(OFFSET)) {
    const v = (m[1] === '+' ? 1 : -1) * (Number(m[2]) + Number(m[3] ?? 0) / 60)
    if (Math.abs(v) <= 14) add(v, v)
  }
  rest = rest.replace(OFFSET, ' ')
  for (const z of NAMED_ZONES) {
    let hit = false
    for (const re of [z.words, z.abbr]) {
      if (!re) continue
      re.lastIndex = 0
      if (re.test(rest)) {
        hit = true
        re.lastIndex = 0
        rest = rest.replace(re, ' ')
      }
    }
    if (hit) add(z.lo, z.hi)
  }
  return Number.isFinite(lo) ? [lo, hi] : null
}

/** Hours between two offset ranges on a line (0 when they overlap). Does not wrap the date line. */
export function zoneGap(a: [number, number], b: [number, number]): number {
  if (a[1] < b[0]) return b[0] - a[1]
  if (b[1] < a[0]) return a[0] - b[1]
  return 0
}

/**
 * Shortest hours between two offset ranges on a 24-hour clock. Pacific and East Asia are ~8 hours apart the short
 * way, not 16 the long way; an 8-hour workday has no overlap at that distance.
 */
export function clockGap(a: [number, number], b: [number, number]): number {
  const linear = zoneGap(a, b)
  if (linear === 0) return 0
  return Math.min(linear, zoneGap(a, [b[0] + 24, b[1] + 24]), zoneGap([a[0] + 24, a[1] + 24], b))
}

/**
 * A remote role counts as in their time zone within this many hours. Further out it is still shown, but never as a strong
 * match, and its score drops with each hour (`timezoneScoreDelta`).
 */
export const SAME_ZONE_GAP_HOURS = 2

/** Points taken off the match score for each hour of clock gap. Same zone is unchanged. */
export const ZONE_SCORE_PER_HOUR = 5

const SCOPE_RANGE: Record<string, [number, number]> = {
  us: [-8, -4],
  uk: [0, 1],
  eu: [0, 3],
}

/** Combined UTC offset span of these countries, or null when none of them can be placed. */
export function utcRangeForCountries(codes: readonly string[], now = new Date()): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  for (const code of codes) {
    const range = candidateUtcRange(code, now)
    if (!range) continue
    lo = Math.min(lo, range[0])
    hi = Math.max(hi, range[1])
  }
  return Number.isFinite(lo) ? [lo, hi] : null
}

type ZoneJob = {
  workplace: string | null
  countries?: string[] | null
  remote_scope?: string | null
  job_facts?: Pick<JobSignals, 'timezone_limit'> | null
}

/**
 * Hours the team is likely in, from the most specific signal down: the posting's own timezone wording, the countries
 * it names, then a region-wide remote scope ("Remote - US"). Unknown (worldwide remote, empty location) returns null
 * so we never guess.
 */
export function jobUtcRange(job: ZoneJob, now = new Date()): [number, number] | null {
  const named = parseTimezoneLimit(job.job_facts?.timezone_limit)
  if (named) return named
  const fromCountries = utcRangeForCountries(job.countries ?? [], now)
  if (fromCountries) return fromCountries
  const scope = job.remote_scope
  return scope && SCOPE_RANGE[scope] ? SCOPE_RANGE[scope] : null
}

/**
 * Hours between a candidate and a remote job's team. null when either side is unknown, or the job is on-site / hybrid
 * (those hours are wherever they would move, not a video-call overlap).
 */
export function locationZoneGap(job: ZoneJob, who: CandidateSignals | undefined, now = new Date()): number | null {
  if (!who?.utcRange) return null
  if (job.workplace === 'onsite' || job.workplace === 'hybrid') return null
  const zone = jobUtcRange(job, now)
  return zone ? clockGap(zone, who.utcRange) : null
}

// ---- the checks -------------------------------------------------------------------------------------------------

export function candidateSignals(
  input: {
    languages: readonly string[]
    homeCountry: string | null
    sponsorship: string | null
    yearsExperience?: number | null
    skills?: readonly string[] | null
    evidence?: string | null
    /** Where they said they live ("Ayer, MA"), or their resume's location. */
    location?: string | null
    /** Whether they said they would move: 'country' or 'international' means on-site jobs elsewhere in the country are fine. */
    relocation?: string | null
    families?: readonly string[] | null
    targetProfiles?: readonly TitleProfile[] | null
  },
  now = new Date(),
): CandidateSignals {
  const home = input.homeCountry && input.homeCountry.toUpperCase() !== 'OTHER' ? input.homeCountry.toUpperCase() : null
  return {
    languages: canonicalLanguages(input.languages),
    homeCountry: home,
    needsSponsorship: input.sponsorship === 'yes',
    utcRange: candidateUtcRange(home, now),
    yearsExperience: input.yearsExperience ?? null,
    skills: input.skills ? [...input.skills] : undefined,
    evidence: input.evidence ?? undefined,
    homePlaces: home && input.location ? placesIn(input.location, home) : [],
    relocation: input.relocation === 'no' || input.relocation === 'country' || input.relocation === 'international' ? input.relocation : null,
    families: input.families ? [...input.families] : undefined,
    targetProfiles: input.targetProfiles ? [...input.targetProfiles] : undefined,
  }
}

/**
 * Languages a posting requires that the candidate doesn't speak. English is assumed for everyone (the product, resume
 * parsing and this app are in English), and a candidate who never listed a language isn't filtered on it.
 *
 * Requirements are free text ("fluent English", "Deutsch auf C2-Niveau", "english/french", "local language"), so each is
 * read for the languages it names. One that names several ("english/french") is met by any of them, and one that
 * names no language we recognise ("local language") rules no one out: an unknown is not a mismatch.
 */
export function missingLanguages(required: readonly string[] | null | undefined, spoken: readonly string[]): string[] {
  if (!required?.length || !spoken.length) return []
  const have = new Set([...spoken.map(canonicalLanguage), 'english'])
  const missing: string[] = []
  for (const phrase of required) {
    const named = languagesIn(phrase)
    if (!named.length || named.some((l) => have.has(l))) continue
    missing.push(named[0])
  }
  return missing
}

type SignalJob = ZoneJob & { job_facts?: JobSignals | null }

/** Whether what the posting says about languages and visas rules this candidate out. Hours never do: a far time zone only keeps a remote job from being a strong match. */
export function passesSignals(job: SignalJob, who: CandidateSignals | undefined): boolean {
  if (!who) return true
  const facts = job.job_facts
  if (facts && missingLanguages(facts.languages, who.languages).length) return false

  // An explicit "no sponsorship" rules out someone who needs it, unless the job is in the country they live in. A
  // remote role that names no country says nothing about where the person would work, so it is left to the ranker.
  if (facts && who.needsSponsorship && facts.visa_sponsorship === 'no') {
    const countries = job.countries ?? []
    const local = !!who.homeCountry && countries.includes(who.homeCountry)
    const placeBound = job.workplace === 'onsite' || job.workplace === 'hybrid' || countries.length > 0
    if (placeBound && !local) return false
  }
  return true
}
