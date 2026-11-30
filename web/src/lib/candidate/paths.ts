import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel } from '@/lib/ai/models'
import { ROLE_FAMILIES, SENIORITIES } from '@/lib/engine/classify'
import { AVOID, CAREER_CHANGE, DIRECTIONS, STRENGTHS, TRACKS, type Preferences, type ResumeProfile } from './profile'

export const pathSchema = z.object({
  paths: z
    .array(
      z.object({
        title: z.string().describe('A real job title to search for, e.g. "Staff Backend Engineer"'),
        roleFamily: z.enum(ROLE_FAMILIES),
        seniority: z.enum(SENIORITIES),
        kind: z.enum(['next-step', 'stretch', 'pivot']).describe('next-step: natural progression; stretch: a reach up; pivot: a change of direction that their skills support'),
        why: z.string().describe('One or two sentences to the candidate as "you": which parts of their history make this fit, and how it moves them towards what they want. Under 35 words'),
      }),
    )
    .max(3),
})
export type CareerPath = z.infer<typeof pathSchema>['paths'][number]

const label = <T extends readonly { id: string; label: string }[]>(list: T, id: string) => list.find((o) => o.id === id)?.label ?? id

/**
 * Looks at where someone has been (resume) next to where they say they want to go (answers) and proposes
 * the few career paths where both line up. Anything the model gets wrong degrades to no suggestions.
 */
export async function suggestCareerPaths(profile: ResumeProfile, prefs: Pick<Preferences, 'direction' | 'strengths' | 'track' | 'avoid' | 'targetRoles' | 'notes' | 'careerChange'>): Promise<CareerPath[]> {
  if (!aiConfigured() || !(profile.headline || profile.experience.length)) return []
  const exp = profile.experience.slice(0, 5).map((e) => `- ${e.title} at ${e.company} (${e.start ?? '?'}–${e.end ?? 'now'})${e.highlights.length ? `: ${e.highlights.slice(0, 3).join('; ')}` : ''}`)
  const { output } = await generateText({
    model: fastModel(),
    output: Output.object({ schema: pathSchema }),
    temperature: 0.3,
    prompt: [
      'You are a career coach who is also a tech recruiter. Suggest up to 3 career paths for this person to search jobs for.',
      'Weigh BOTH where they have been and where they say they want to go. Include the most natural next step first.',
      'If they want something different or more scope, include a path that gets them there using skills they already have.',
      'Each path will be used to search real job listings, so make it something a listing shows: a title, a level, a field, tools, and whether it manages people.',
      'Do not base a path on things listings do not show, like company culture, stage, or growth.',
      'Only suggest paths their history credibly supports. Use plain, real job titles. Never invent experience.',
      '',
      `Headline: ${profile.headline}`,
      `Summary: ${profile.summary}`,
      `Level: ${profile.seniority}${profile.yearsExperience != null ? `, ${profile.yearsExperience} years` : ''}`,
      `Skills: ${profile.skills.slice(0, 20).join(', ')}`,
      exp.length ? `Experience:\n${exp.join('\n')}` : '',
      '',
      `Wants next: ${prefs.direction ? label(DIRECTIONS, prefs.direction) : 'not said'}`,
      prefs.targetRoles.length ? `Aiming for: ${prefs.targetRoles.join(', ')}` : '',
      prefs.careerChange && prefs.careerChange !== 'same' ? `Changing careers: ${label(CAREER_CHANGE, prefs.careerChange)}. Suggest the entry points their skills carry over to, not only roles like their last one.` : '',
      prefs.strengths.length ? `Wants to spend their time on: ${prefs.strengths.map((s) => label(STRENGTHS, s)).join(', ')}` : '',
      prefs.track ? `Leading people: ${label(TRACKS, prefs.track)}` : '',
      prefs.notes ? `In their own words:\n${prefs.notes}` : '',
      prefs.avoid.length ? `Avoid: ${prefs.avoid.map((s) => label(AVOID, s)).join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  })
  const seen = new Set<string>()
  return output.paths.filter((p) => {
    const key = p.title.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}
