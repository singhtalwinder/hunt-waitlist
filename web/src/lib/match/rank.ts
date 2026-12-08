import { generateText, Output } from 'ai'
import { z } from 'zod'
import { smartModel, smartProviderOptions } from '@/lib/ai/models'
import { recordUsage } from '@/lib/ai/telemetry'
import { yearsFromHistory } from '@/lib/candidate/history'
import {
  AVOID,
  CAREER_CHANGE,
  COMPANY_TYPES,
  countryLabel,
  DIRECTIONS,
  EMPLOYMENT_TYPES,
  RELOCATION,
  remoteCountriesFor,
  wantsOffice,
  wantsRemote,
  SPONSORSHIP,
  STRENGTHS,
  STRICTNESS,
  TRACKS,
  type Preferences,
  type ResumeProfile,
} from '@/lib/candidate/profile'
import type { Explanation, Verdict } from './score'

export const RANK_CHUNK = 10
/**
 * After scores land, only this many strong matches get a written explanation — the ones the person actually sees first.
 * The explanation is the one call on the stronger (pricier) model, so it is spent where it matters most; every other
 * match keeps its score and verdict and shows the rule-based explanation.
 */
export const MAX_EXPLAINED = 10

export interface RankJob {
  id: string
  title: string
  company: string
  location: string | null
  seniority: string | null
  employmentType: string | null
  salary: string | null
  description: string | null
  /** What reading the posting found: the years, must-have skills and credentials it asks for. Missing for a posting nobody has read. */
  facts?: RankFacts | null
}

export interface RankFacts {
  yearsMin: number | null
  yearsMax: number | null
  requiredSkills: string[]
  niceSkills: string[]
  education: string | null
  managesPeople: boolean | null
  clearance: string | null
  travel: string | null
  onCall: boolean | null
  summary: string | null
}

export interface JobScore {
  score: number
  verdict: Verdict
}

export type JobExplanation = Omit<Explanation, 'similarity'>

const scoreSchema = z.object({
  results: z.array(
    z.object({
      n: z.number().int().describe('The job number from the list'),
      score: z.number().int().min(0).max(100),
      verdict: z.enum(['strong', 'stretch', 'skip']),
    }),
  ),
})

const explainSchema = z.object({
  results: z.array(
    z.object({
      n: z.number().int().describe('The job number from the list'),
      why: z.string().describe('One or two sentences, addressed to the candidate as "you"'),
      strengths: z.array(z.string()).max(3).describe('Specific reasons they fit, citing their experience'),
      stretches: z.array(z.string()).max(3).describe('Honest gaps or risks'),
      interviewLikelihood: z.enum(['low', 'medium', 'high']),
    }),
  ),
})

const JUDGE = [
  'You are a senior recruiter, expert in the candidate\'s own field, judging whether they should apply to each job.',
  'Score 0-100 for how well they fit AND how likely they would get an interview.',
  'verdict: "strong" = clearly qualified and aligned with what they want; "stretch" = plausible but with real gaps;',
  '"skip" = wrong level, wrong field, violates their dealbreakers, or they would not get an interview.',
  'Judge fit against where the candidate wants to go as well as where they have been. Their history shows what they can do;',
  '"Aiming for", "Wants" and "Wants to spend their time on" show what they want next. A role that uses their strengths and moves them towards that goal beats a lateral move.',
  'If they want more scope, that means more responsibility in the kind of work they already do or the titles they are aiming for, not a different occupation. A hands-on engineering CTO is skip for an operations director even if leadership could transfer. Management titles (GM, country/city manager, MD) are the same kind of work as operations leadership; a functional C-level (CTO, CPO, CMO, CFO) is a different skillset.',
  'A posting that requires a specialist craft (software, data, security, clinical, legal) is skip unless their history or skills show that craft. Years of experience the posting asks for above what they have is skip.',
  'If they are aiming for specific titles, skip a job that is a different occupation from those titles and from their history. Stretch is for a real gap inside the same kind of work, not a career they have not started.',
  'If they are changing careers, weigh transferable skills and the direction they are heading above the title on their last job. Say plainly under stretches what they would have to learn.',
  'Organisation types they like are a preference, not a rule. Use what you know about the named company and what the description says (size, funding, research, public sector). A mismatch lowers the score a little and belongs under stretches; if you cannot tell, treat it as unknown.',
  'Visa: where they live is separate from where they want to work, and jobs outside the countries they want are already filtered out. If they need sponsorship, only mark a job down when the description clearly says it does not sponsor or requires existing work authorisation.',
  'You only have the job description. Judge from what it actually says: title, level, responsibilities, tools, domain, location, pay, whether it manages people.',
  'If it says nothing about something (team size, company stage, culture, growth, stability), treat that as unknown. Do not guess, do not penalise it, and do not claim it in your reasons.',
  'Only treat an avoid item as violated when the description clearly shows it.',
  'Spoken languages they listed are facts. Roles that require a language they did not list were already removed, so a language gap you still see is one the posting only prefers, or fluency beyond what they listed: mention it under stretches and do not treat it as disqualifying. Do not mark a job down for time zone: hours far from where they live are scored separately.',
  'Jobs they saved or applied to before show what appeals to them; jobs they dismissed show what does not. Use these as light evidence about taste, never over their stated preferences or dealbreakers.',
  'Be honest and specific. Cite their actual experience. Never invent experience they do not have.',
  'Each job can carry a "Posting says" line: the years it asks for, the skills and credentials it requires, whether the role manages people, the education asked for. These were read from the whole posting and are more reliable than the excerpt, which may be company boilerplate. Check every one against the candidate\'s resume.',
  'A required licence or certification the resume does not show (CPA, nursing or medical licence, bar admission, Series 7/63, engineer\'s licence) is skip, not stretch. A required skill or tool they have no sign of is a gap you must name; several missing must-haves cap the job at stretch. Skills of a different stack in the same field (Java for someone who works in .NET, SEO for someone in paid media) are gaps, not matches.',
  'If the posting asks for more years than they have, it cannot be strong: stretch if the gap is a year or two, skip beyond that.',
  'Location: an on-site or hybrid job has to be reachable from where they live. One in a different city or region of their own country (another state, a metro hours away) is skip when they said they would not move, and at most a stretch when they never said; when they said they would move within the country, or to that country, any city there is fine. Where they want to work in a country other than the one they live in, they are moving there, so any city in that country is fine. A remote job that lists the states or cities it hires in and leaves out where they live is skip. A remote job open to their country is fine.',
  'Calibrate: "strong" is rare. Reserve it for roles where, reading their resume against the posting, you would put them in the top handful of applicants: same kind of work, right level, the must-haves shown. Across a typical list, roughly one in five jobs deserves strong. Prefer stretch when in doubt. Scores of 85 and above are for near-perfect fits only.',
  'Postings that are not a real job (a company\'s contact page, an investor portfolio listing, a careers landing page with no role described) are skip.',
]

const label = <T extends readonly { id: string; label: string }[]>(list: T, id: string | null) => list.find((o) => o.id === id)?.label

/** Titles of roles the candidate acted on in earlier lists. */
export interface MatchFeedback {
  liked: string[]
  passed: string[]
}

function candidateBrief(profile: ResumeProfile, prefs: Preferences, feedback?: MatchFeedback): string {
  const years = profile.yearsExperience ?? yearsFromHistory(profile.experience)
  const exp = profile.experience
    .slice(0, 5)
    .map((e) => `- ${e.title} at ${e.company} (${e.start ?? '?'}–${e.end ?? 'now'})${e.highlights.length ? `: ${e.highlights.join('; ')}` : ''}`)
  return [
    `Headline: ${profile.headline}`,
    `Summary: ${profile.summary}`,
    `Level: ${profile.seniority}${years != null ? `, ${years} years` : ''}${prefs.freshGraduate ? ', recent graduate with no work history yet' : ''}`,
    `Skills: ${profile.skills.join(', ')}`,
    profile.languages.length ? `Languages: ${profile.languages.join(', ')}` : '',
    exp.length ? `Experience:\n${exp.join('\n')}` : '',
    `Wants: ${label(DIRECTIONS, prefs.direction) ?? 'open'}. Strictness: ${label(STRICTNESS, prefs.strictness)}.`,
    prefs.targetRoles.length ? `Aiming for: ${prefs.targetRoles.join(', ')}` : '',
    prefs.careerChange ? `Changing careers: ${label(CAREER_CHANGE, prefs.careerChange)}` : '',
    prefs.companyTypes.length ? `Organisations they like: ${prefs.companyTypes.map((t) => label(COMPANY_TYPES, t)).join('; ')}` : '',
    prefs.homeCountry ? `Lives in: ${[prefs.homePlace ?? profile.location, countryLabel(prefs.homeCountry)].filter(Boolean).join(', ')}` : '',
    wantsOffice(prefs) ? `Willing to move for an on-site or hybrid job: ${prefs.relocation ? label(RELOCATION, prefs.relocation) : 'did not say'}` : '',
    wantsOffice(prefs) && prefs.relocation === 'international' && prefs.relocateCountries.length ? `Would move to: ${prefs.relocateCountries.map((c) => countryLabel(c) ?? c).join(', ')}` : '',
    wantsRemote(prefs) && remoteCountriesFor(prefs).length ? `Wants remote jobs open to: ${remoteCountriesFor(prefs).map((c) => countryLabel(c) ?? c).join(', ')}` : '',
    prefs.sponsorship ? `Visa: ${label(SPONSORSHIP, prefs.sponsorship)}` : '',
    prefs.employmentTypes.length ? `Wants: ${prefs.employmentTypes.map((t) => label(EMPLOYMENT_TYPES, t)).join(', ')} work` : '',
    prefs.minSalary ? `Salary expectation: ${prefs.salaryCurrency ?? ''} ${prefs.minSalary}`.replace('  ', ' ') : '',
    prefs.track ? `Leading people: ${label(TRACKS, prefs.track)}` : '',
    prefs.strengths.length ? `Wants to spend their time on: ${prefs.strengths.map((s) => label(STRENGTHS, s)).join(', ')}` : '',
    prefs.avoid.length ? `Avoid: ${prefs.avoid.map((s) => label(AVOID, s)).join(', ')}` : '',
    prefs.notes ? `Their notes: ${prefs.notes}` : '',
    feedback?.liked.length ? `Saved or applied to before: ${feedback.liked.join('; ')}` : '',
    feedback?.passed.length ? `Dismissed before: ${feedback.passed.join('; ')}` : '',
    profile.education.length ? `Education: ${profile.education.map((e) => [e.degree, e.school].filter(Boolean).join(', ')).join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** What the posting says it needs, as one line the judge can check against the resume. Empty for a posting nobody has read. */
export function factsLine(f: RankFacts | null | undefined): string {
  if (!f) return ''
  const years = f.yearsMin != null ? `${f.yearsMin}${f.yearsMax != null && f.yearsMax > f.yearsMin ? `-${f.yearsMax}` : '+'} years` : null
  const parts = [
    years ? `asks ${years}` : null,
    f.requiredSkills.length ? `requires ${f.requiredSkills.slice(0, 12).join(', ')}` : null,
    f.niceSkills.length ? `nice to have ${f.niceSkills.slice(0, 6).join(', ')}` : null,
    f.education ? `education: ${f.education.replace('_', ' ')}` : null,
    f.managesPeople === true ? 'manages people' : f.managesPeople === false ? 'no direct reports' : null,
    f.clearance === 'required' ? 'security clearance required' : null,
    f.travel === 'frequent' ? 'frequent travel' : null,
    f.onCall ? 'on call' : null,
  ].filter(Boolean)
  const summary = f.summary ? ` Summary: ${f.summary.replace(/\s+/g, ' ').slice(0, 400)}` : ''
  return parts.length || summary ? `Posting says: ${parts.join('; ')}.${summary}` : ''
}

const EXCERPT_CHARS = 1800
const REQUIREMENTS = /\b(requirements?|qualifications?|what you(?:'|’)?ll need|what you will need|what we(?:'|’)?re looking for|what we are looking for|about you|who you are|must[- ]haves?|you have|skills (?:and|&) experience)\b/i

/**
 * The part of a description the judge reads. The opening says what the role is, but the must-haves usually sit further
 * down, past company boilerplate, so a long description is cut to its opening plus the requirements section.
 */
export function excerpt(description: string | null | undefined): string {
  const text = (description ?? '').replace(/\s+/g, ' ').trim()
  if (text.length <= EXCERPT_CHARS) return text
  const head = 700
  const rest = text.slice(head)
  const at = rest.search(REQUIREMENTS)
  if (at < 0) return text.slice(0, EXCERPT_CHARS)
  const from = head + Math.max(0, at - 20)
  return `${text.slice(0, head)} […] ${text.slice(from, from + (EXCERPT_CHARS - head))}`
}

function jobBlock(job: RankJob, n: number, score?: JobScore): string {
  const judged = score ? `Score ${score.score}, ${score.verdict}` : null
  return [
    `### Job ${n}: ${job.title} at ${job.company}`,
    [judged, job.location, job.seniority, job.employmentType, job.salary].filter(Boolean).join(' · '),
    factsLine(job.facts),
    excerpt(job.description),
  ]
    .filter(Boolean)
    .join('\n')
}

function jobsPrompt(profile: ResumeProfile, prefs: Preferences, jobs: RankJob[], scores?: JobScore[], feedback?: MatchFeedback): string {
  return [
    '## Candidate',
    candidateBrief(profile, prefs, feedback),
    '',
    '## Jobs',
    jobs.map((j, i) => jobBlock(j, i + 1, scores?.[i])).join('\n\n'),
  ].join('\n')
}

export function isRetryableLlmError(err: unknown): boolean {
  return err instanceof Error && /rate limit|\bquota\b|\b429\b|\b5\d{2}\b|timeout|ECONN|fetch failed/i.test(err.message)
}

/**
 * Highest-scoring strong matches. Skips are stored, never shown, and stretches are shown with the rule-based
 * explanation, so neither takes an explanation slot. Ties break on id so the set is stable across runs.
 */
export function pickJobsToExplain<T extends { id: string }>(jobs: readonly T[], scores: Map<string, JobScore>, limit = MAX_EXPLAINED): Array<T & JobScore> {
  return jobs
    .flatMap((job) => {
      const scored = scores.get(job.id)
      return scored && scored.verdict === 'strong' ? [{ ...job, ...scored }] : []
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit)
}

/**
 * First pass: score and verdict only, so all shortlisted jobs can be judged in parallel before anyone
 * sees a list. Jobs the model skips or garbles come back missing and keep their heuristic score. It runs on the stronger
 * model: the cheap one let through jobs that asked for skills, a stack or a field the resume did not show.
 */
export async function scoreJobs(profile: ResumeProfile, prefs: Preferences, jobs: RankJob[], feedback?: MatchFeedback): Promise<Map<string, JobScore>> {
  const { output, usage } = await generateText({
    model: smartModel(),
    providerOptions: smartProviderOptions(),
    output: Output.object({ schema: scoreSchema }),
    temperature: 0,
    prompt: [...JUDGE, 'Return a score and verdict for every job number. Do not write reasons.', '', jobsPrompt(profile, prefs, jobs, undefined, feedback)].join('\n'),
  })
  recordUsage('match-judge', { input: usage?.inputTokens, output: usage?.outputTokens })
  const out = new Map<string, JobScore>()
  for (const r of output.results) {
    const job = jobs[r.n - 1]
    if (!job || out.has(job.id)) continue
    out.set(job.id, { score: Math.round(r.score), verdict: r.verdict })
  }
  return out
}

/**
 * Writes the copy for jobs whose scores are already decided. Does not re-judge: the first list the person sees
 * has to stay in the order the score pass produced.
 */
export async function explainJobs(profile: ResumeProfile, prefs: Preferences, jobs: Array<RankJob & JobScore>, feedback?: MatchFeedback): Promise<Map<string, JobExplanation>> {
  const { output, usage } = await generateText({
    model: smartModel(),
    providerOptions: smartProviderOptions(),
    output: Output.object({ schema: explainSchema }),
    temperature: 0.2,
    prompt: [
      ...JUDGE,
      'The score and verdict on each job are already decided. Write the explanation the candidate will read.',
      'Do not change the score or verdict. interviewLikelihood should match the verdict (strong → high or medium, stretch → medium or low, skip → low).',
      'Return one result for every job number.',
      '',
      jobsPrompt(
        profile,
        prefs,
        jobs,
        jobs.map((j) => ({ score: j.score, verdict: j.verdict })),
        feedback,
      ),
    ].join('\n'),
  })
  recordUsage('match-explain', { input: usage?.inputTokens, output: usage?.outputTokens })
  const out = new Map<string, JobExplanation>()
  for (const r of output.results) {
    const job = jobs[r.n - 1]
    if (!job || out.has(job.id)) continue
    out.set(job.id, {
      why: r.why,
      strengths: r.strengths,
      stretches: r.stretches,
      interviewLikelihood: r.interviewLikelihood,
      source: 'llm',
    })
  }
  return out
}
