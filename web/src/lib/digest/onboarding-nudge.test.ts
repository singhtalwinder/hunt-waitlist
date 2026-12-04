import { describe, expect, it } from 'vitest'
import { dueForNudge, inferredLastStep, nudgeStage, renderOnboardingNudge } from './onboarding-nudge'

describe('nudgeStage', () => {
  it('treats no progress as the resume screen', () => {
    expect(nudgeStage(null)).toBe('resume')
    expect(nudgeStage('resume')).toBe('resume')
    expect(nudgeStage('experience')).toBe('resume')
    expect(nudgeStage('education')).toBe('resume')
    expect(nudgeStage('about')).toBe('resume')
  })

  it('groups the “where you are headed” questions', () => {
    expect(nudgeStage('direction')).toBe('direction')
    expect(nudgeStage('targetRole')).toBe('direction')
    expect(nudgeStage('strengths')).toBe('direction')
  })

  it('groups place and terms together', () => {
    expect(nudgeStage('homeCountry')).toBe('place')
    expect(nudgeStage('workplaces')).toBe('place')
    expect(nudgeStage('minSalary')).toBe('place')
    expect(nudgeStage('languages')).toBe('place')
  })

  it('treats dealbreakers and the profile form as review', () => {
    expect(nudgeStage('avoid')).toBe('review')
    expect(nudgeStage('review')).toBe('review')
  })
})

describe('renderOnboardingNudge', () => {
  it('includes a continue CTA, unsubscribe button, and the first name', () => {
    const email = renderOnboardingNudge({
      stage: 'place',
      name: 'Regina Irabor',
      unsubscribe: 'https://hunt.careers/api/unsubscribe?c=1&t=2',
    })
    expect(email.subject).toMatch(/which you can take/i)
    expect(email.html).toContain('Hi Regina,')
    expect(email.html).not.toContain('Hi Regina, Without')
    expect(email.html).toContain('/app/onboarding')
    expect(email.html).toContain('Finish setup')
    expect(email.html).not.toContain('text-align:center')
    expect(email.html).toContain('Unsubscribe')
    expect(email.html).toContain('https://hunt.careers/api/unsubscribe?c=1&amp;t=2')
    expect(email.text).toContain('Unsubscribe: https://hunt.careers/api/unsubscribe?c=1&t=2')
  })

  it('keeps copy free of em dashes', () => {
    for (const stage of ['resume', 'direction', 'place', 'review'] as const) {
      const email = renderOnboardingNudge({ stage, name: 'Priya', unsubscribe: 'https://x/u' })
      expect(email.subject + email.html + email.text).not.toMatch(/[—–]/)
    }
  })
})

describe('dueForNudge', () => {
  const now = new Date('2026-12-03T13:00:00Z')
  const ago = (hours: number) => new Date(now.getTime() - hours * 3600_000).toISOString()

  it('waits two hours after signup before the resume email', () => {
    expect(dueForNudge({ createdAt: ago(1), lastNudgeStage: null, lastStep: null, lastStepAt: null }, now)).toBeNull()
    expect(dueForNudge({ createdAt: ago(2), lastNudgeStage: null, lastStep: null, lastStepAt: null }, now)).toBe('resume')
  })

  it('sends the stage they stalled on, not an earlier one', () => {
    expect(
      dueForNudge({ createdAt: ago(72), lastNudgeStage: null, lastStep: 'homeCountry', lastStepAt: ago(30) }, now),
    ).toBe('place')
  })

  it('does not repeat a stage already emailed', () => {
    expect(
      dueForNudge({ createdAt: ago(72), lastNudgeStage: 'place', lastStep: 'workplaces', lastStepAt: ago(48) }, now),
    ).toBeNull()
  })

  it('can send the next stage after they move on and stall again', () => {
    expect(
      dueForNudge({ createdAt: ago(72), lastNudgeStage: 'direction', lastStep: 'review', lastStepAt: ago(3) }, now),
    ).toBe('review')
    expect(
      dueForNudge({ createdAt: ago(72), lastNudgeStage: 'direction', lastStep: 'review', lastStepAt: ago(1) }, now),
    ).toBeNull()
  })
})

describe('inferredLastStep', () => {
  it('uses the event, else a stored resume as past the upload screen', () => {
    expect(inferredLastStep('avoid', 'u/cv.pdf')).toBe('avoid')
    expect(inferredLastStep(null, 'u/cv.pdf')).toBe('direction')
    expect(inferredLastStep(null, null)).toBeNull()
  })
})

