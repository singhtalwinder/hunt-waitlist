import { generateText, Output } from 'ai'
import { z } from 'zod'
import { smartModel } from '@/lib/ai/models'
import {
  AVOID,
  CAREER_CHANGE,
  COMPANY_TYPES,
  countryLabel,
  DIRECTIONS,
  EMPLOYMENT_TYPES,
  SPONSORSHIP,
  STRENGTHS,
  STRICTNESS,
  TRACKS,
  type Preferences,
  type ResumeProfile,
} from '@/lib/candidate/profile'
import type { Explanation, Verdict } from './score'

export const RANK_CHUNK = 10

export interface RankJob {
  id: string
  title: string
  company: string
  location: string | null
  seniority: string | null
  employmentType: string | null
  salary: string | null
  description: string | null
}

const rankSchema = z.object({
  results: z.array(
    z.object({
      n: z.number().int().describe('The job number from the list'),
      score: z.number().int().min(0).max(100),
      verdict: z.enum(['strong', 'stretch', 'skip']),
      why: z.string().describe('One or two sentences, addressed to the candidate as "you"'),
      strengths: z.array(z.string()).max(3).describe('Specific reasons they fit, citing their experience'),
      stretches: z.array(z.string()).max(3).describe('Honest gaps or risks'),
      interviewLikelihood: z.enum(['low', 'medium', 'high']),
    }),
  ),
})

const label = <T extends readonly { id: string; label: string }[]>(list: T, id: string | null) => list.find((o) => o.id === id)?.label

function candidateBrief(profile: ResumeProfile, prefs: Preferences): string {
  const exp = profile.experience
    .slice(0, 5)
    .map((e) => `- ${e.title} at ${e.company} (${e.start ?? '?'}–${e.end ?? 'now'})${e.highlights.length ? `: ${e.highlights.join('; ')}` : ''}`)
  return [
    `Headline: ${profile.headline}`,
    `Summary: ${profile.summary}`,
    `Level: ${profile.seniority}${profile.yearsExperience != null ? `, ${profile.yearsExperience} years` : ''}`,
    `Skills: ${profile.skills.join(', ')}`,
    exp.length ? `Experience:\n${exp.join('\n')}` : '',
    `Wants: ${label(DIRECTIONS, prefs.direction) ?? 'open'}. Strictness: ${label(STRICTNESS, prefs.strictness)}.`,
    prefs.targetRoles.length ? `Aiming for: ${prefs.targetRoles.join(', ')}` : '',
    prefs.careerChange ? `Changing careers: ${label(CAREER_CHANGE, prefs.careerChange)}` : '',
    prefs.companyTypes.length ? `Organisations they like: ${prefs.companyTypes.map((t) => label(COMPANY_TYPES, t)).join('; ')}` : '',
    prefs.homeCountry ? `Lives in: ${[profile.location, countryLabel(prefs.homeCountry)].filter(Boolean).join(', ')}` : '',
    prefs.workCountries.length ? `Wants to work in: ${prefs.workCountries.map((c) => countryLabel(c) ?? c).join(', ')}` : '',
    prefs.sponsorship ? `Visa: ${label(SPONSORSHIP, prefs.sponsorship)}` : '',
    prefs.employmentTypes.length ? `Wants: ${prefs.employmentTypes.map((t) => label(EMPLOYMENT_TYPES, t)).join(', ')} work` : '',
    prefs.minSalary ? `Minimum base salary: ${prefs.salaryCurrency ?? ''} ${prefs.minSalary}`.replace('  ', ' ') : '',
    prefs.track ? `Leading people: ${label(TRACKS, prefs.track)}` : '',
    prefs.strengths.length ? `Wants to spend their time on: ${prefs.strengths.map((s) => label(STRENGTHS, s)).join(', ')}` : '',
    prefs.avoid.length ? `Avoid: ${prefs.avoid.map((s) => label(AVOID, s)).join(', ')}` : '',
    prefs.notes ? `Their notes: ${prefs.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

function jobBlock(job: RankJob, n: number): string {
  return [
    `### Job ${n}: ${job.title} at ${job.company}`,
    [job.location, job.seniority, job.employmentType, job.salary].filter(Boolean).join(' · '),
    (job.description ?? '').replace(/\s+/g, ' ').slice(0, 1800),
  ].join('\n')
}

/**
 * One model call judges up to ten jobs for one candidate. Jobs the model skips or garbles come back
 * missing, and the caller falls back to the heuristic for those, so a bad response never loses a match.
 */
export async function rankJobs(profile: ResumeProfile, prefs: Preferences, jobs: RankJob[]) {
  const { output } = await generateText({
    model: smartModel(),
    output: Output.object({ schema: rankSchema }),
    temperature: 0.2,
    prompt: [
      'You are a senior tech recruiter judging whether a candidate should apply to each job.',
      'Score 0-100 for how well they fit AND how likely they would get an interview.',
      'verdict: "strong" = clearly qualified and aligned with what they want; "stretch" = plausible but with real gaps;',
      '"skip" = wrong level, wrong field, violates their dealbreakers, or they would not get an interview.',
      'Judge fit against where the candidate wants to go as well as where they have been. Their history shows what they can do;',
      '"Aiming for", "Wants" and "Wants to spend their time on" show what they want next. A role that uses their strengths and moves them towards that goal beats a lateral move.',
      'If they want something meaningfully different or more scope, do not mark a job down for lacking direct experience in it when their skills clearly transfer; say what the gap is under stretches.',
      'If they are changing careers, weigh transferable skills and the direction they are heading above the title on their last job. Say plainly under stretches what they would have to learn.',
      'Organisation types they like are a preference, not a rule. Use what you know about the named company and what the description says (size, funding, research, public sector). A mismatch lowers the score a little and belongs under stretches; if you cannot tell, treat it as unknown.',
      'Visa: where they live is separate from where they want to work, and jobs outside the countries they want are already filtered out. If they need sponsorship, only mark a job down when the description clearly says it does not sponsor or requires existing work authorisation.',
      'You only have the job description. Judge from what it actually says: title, level, responsibilities, tools, domain, location, pay, whether it manages people.',
      'If it says nothing about something (team size, company stage, culture, growth, stability), treat that as unknown. Do not guess, do not penalise it, and do not claim it in your reasons.',
      'Only treat an avoid item as violated when the description clearly shows it.',
      'Be honest and specific. Cite their actual experience. Never invent experience they do not have.',
      'Return one result for every job number.',
      '',
      '## Candidate',
      candidateBrief(profile, prefs),
      '',
      '## Jobs',
      jobs.map((j, i) => jobBlock(j, i + 1)).join('\n\n'),
    ].join('\n'),
  })
  const out = new Map<string, { score: number; verdict: Verdict; explanation: Omit<Explanation, 'similarity'> }>()
  for (const r of output.results) {
    const job = jobs[r.n - 1]
    if (!job || out.has(job.id)) continue
    out.set(job.id, {
      score: Math.round(r.score),
      verdict: r.verdict,
      explanation: { why: r.why, strengths: r.strengths, stretches: r.stretches, interviewLikelihood: r.interviewLikelihood, source: 'llm' },
    })
  }
  return out
}
