import { ONBOARDING_STEPS } from '@/lib/analytics/events'
import { candidateFooter, escapeHtml, FONT_HEADING, gray, pillButton, brandEmailLayout } from '@/lib/email/layout'
import { siteUrl } from '@/lib/env'

export const NUDGE_STAGES = ['resume', 'direction', 'place', 'review'] as const
export type NudgeStage = (typeof NUDGE_STAGES)[number]

const STEP_STAGE: Record<string, NudgeStage> = {
  resume: 'resume',
  experience: 'resume',
  education: 'resume',
  about: 'resume',
  direction: 'direction',
  careerChange: 'direction',
  roleFamilies: 'direction',
  targetRole: 'direction',
  track: 'direction',
  strengths: 'direction',
  companyTypes: 'place',
  homeCountry: 'place',
  workplaces: 'place',
  homePlace: 'place',
  relocation: 'place',
  relocateCountries: 'place',
  remoteCountries: 'place',
  workCountries: 'place',
  sponsorship: 'place',
  employmentTypes: 'place',
  languages: 'place',
  minSalary: 'place',
  avoid: 'review',
  strictness: 'review',
  review: 'review',
}

const COPY: Record<
  NudgeStage,
  { subject: string; headline: string; body: string[]; cta: string }
> = {
  resume: {
    subject: 'Roles that fit you are already in Hunt',
    headline: 'The names are a few minutes away.',
    body: [
      "Hunt already has the jobs. Start with your resume, or type it in, and we only surface the ones you'd actually get.",
      'A few minutes, then we show you who.',
    ],
    cta: 'Continue setup',
  },
  direction: {
    subject: 'Your matches are a few questions away',
    headline: 'The list is a few answers away.',
    body: [
      "Finish the questions about the kind of work and we'll pull the roles you'd actually get. Not a keyword dump.",
      "They're waiting on the other side.",
    ],
    cta: 'Pick up where you left off',
  },
  place: {
    subject: "We have roles. We don't know which you can take",
    headline: 'Where you can work unlocks the list.',
    body: [
      "This is how we tell a remote role that's open to you from one that means moving.",
      "Tell us, and we'll only show the jobs that fit.",
    ],
    cta: 'Finish setup',
  },
  review: {
    subject: 'Your matches are waiting on one last look',
    headline: 'One look, then we show you who.',
    body: [
      "You've answered the questions. Check the profile, fix anything that's off, and the roles that fit are on the other side.",
      'Most people see them in under a minute.',
    ],
    cta: 'Review your profile',
  },
}

/** Keep the last two words together so a headline doesn't wrap a single word onto its own line. */
function glueLast(text: string): string {
  const i = text.lastIndexOf(' ')
  if (i <= 0) return escapeHtml(text)
  return `${escapeHtml(text.slice(0, i))}&nbsp;${escapeHtml(text.slice(i + 1))}`
}

export function nudgeStage(lastStep: string | null | undefined): NudgeStage {
  if (!lastStep) return 'resume'
  return STEP_STAGE[lastStep] ?? 'resume'
}

/** No onboarding-step event yet: a stored resume means they already left the upload screen. */
export function inferredLastStep(eventStep: string | null | undefined, resumePath: string | null | undefined): string | null {
  if (eventStep) return eventStep
  if (resumePath) return 'direction'
  return null
}

/** Wait this long after the last onboarding action (or signup) before the first email for a stage. */
export const NUDGE_STALL_MS = 2 * 3600_000

export interface NudgeCandidate {
  createdAt: string
  lastNudgeStage: string | null
  lastStep: string | null
  lastStepAt: string | null
}

/**
 * The stage email to send now, or null if they have not stalled long enough, or we already sent this stage.
 * One email per stage; if they move on and stall again, the next stage can go out after another two hours.
 */
export function dueForNudge(c: NudgeCandidate, now: Date = new Date()): NudgeStage | null {
  const stage = nudgeStage(c.lastStep)
  if (c.lastNudgeStage === stage) return null
  const stalledAt = Date.parse(c.lastStepAt ?? c.createdAt)
  if (!Number.isFinite(stalledAt) || now.getTime() - stalledAt < NUDGE_STALL_MS) return null
  return stage
}

export function nudgeStepLabel(lastStep: string | null | undefined): string {
  const id = lastStep || 'resume'
  return ONBOARDING_STEPS.find((s) => s.id === id)?.label ?? 'Resume'
}

export function renderOnboardingNudge(input: {
  stage: NudgeStage
  name: string | null
  unsubscribe: string
}): { subject: string; html: string; text: string } {
  const copy = COPY[input.stage]
  const first = input.name?.split(' ')[0] ?? null
  const continueUrl = `${siteUrl()}/app/onboarding`
  const p = `margin:12px 0 0;font-size:16px;line-height:1.5;color:${gray[600]}`
  const hi = first ? `<p style="${p}">Hi ${escapeHtml(first)},</p>` : ''
  const paras = copy.body
    .map((line, i) => `<p style="${p}${i === copy.body.length - 1 ? ';margin-bottom:22px' : ''}">${glueLast(line)}</p>`)
    .join('\n')
  const body = `<h1 style="margin:0;font-family:${FONT_HEADING};font-size:26px;line-height:1.25;font-weight:800;letter-spacing:-.02em;color:${gray[900]}">${glueLast(copy.headline)}</h1>
${hi}
${paras}
${pillButton(continueUrl, copy.cta)}`
  const footer = candidateFooter(
    input.unsubscribe,
    "You started signing up for Hunt. We'll stop these once you finish setup.",
  )
  const text = [
    first ? `Hi ${first},` : 'Hi,',
    '',
    copy.headline,
    '',
    copy.body.join('\n\n'),
    '',
    `${copy.cta}: ${continueUrl}`,
    '',
    `Unsubscribe: ${input.unsubscribe}`,
  ].join('\n')
  return {
    subject: copy.subject,
    text,
    html: brandEmailLayout({ preheader: copy.headline, body, footer }),
  }
}
