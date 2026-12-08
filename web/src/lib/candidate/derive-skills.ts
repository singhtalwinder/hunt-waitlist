import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel, fastProviderOptions } from '@/lib/ai/models'
import type { ResumeProfile } from './profile'

const MAX_SKILLS = 20
const schema = z.object({
  skills: z.array(z.string().trim().min(1).max(60)).max(MAX_SKILLS).describe('Concrete tools, technologies, methods and domains the work history shows, most important first'),
})

/** Skills are never asked for. A resume gives them; with none, the work history does. */
export const needsDerivedSkills = (profile: Pick<ResumeProfile, 'skills' | 'experience'>) => profile.skills.length < 3 && profile.experience.length > 0

/**
 * Reads skills out of the roles someone typed in, for people with no resume. Only what the history shows: nothing is
 * added to flatter the profile. Returns what was already there when the model is off or fails, so saving never waits on it.
 */
export async function deriveSkills(profile: Pick<ResumeProfile, 'skills' | 'experience' | 'headline' | 'summary'>): Promise<string[]> {
  if (!needsDerivedSkills(profile) || !aiConfigured()) return profile.skills
  const roles = profile.experience
    .slice(0, 6)
    .map((e) => `- ${e.title} at ${e.company} (${e.start ?? '?'}–${e.end ?? 'now'})${e.highlights.length ? `: ${e.highlights.slice(0, 8).join('; ')}` : ''}`)
    .join('\n')
  try {
    const { output } = await generateText({
      model: fastModel(),
      providerOptions: fastProviderOptions(),
      output: Output.object({ schema }),
      temperature: 0,
      prompt: [
        'List the skills this person has, from their work history only: tools, programming languages, technologies, methods, certifications and domains a recruiter would search for.',
        'Use the names a job posting would use ("PostgreSQL", "Salesforce", "financial reporting"). Only what the history clearly shows or directly implies. Never invent.',
        '',
        profile.headline ? `Headline: ${profile.headline}` : '',
        profile.summary ? `Summary: ${profile.summary}` : '',
        `Work history:\n${roles}`,
      ]
        .filter(Boolean)
        .join('\n'),
    })
    const seen = new Set<string>()
    const merged = [...profile.skills, ...output.skills].filter((s) => {
      const key = s.trim().toLowerCase()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })
    return merged.slice(0, 30)
  } catch (err) {
    console.error('derive skills failed', err)
    return profile.skills
  }
}
