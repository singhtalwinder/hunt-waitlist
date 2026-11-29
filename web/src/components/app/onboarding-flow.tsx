'use client'

import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useState } from 'react'
import type { SaveProfileInput } from '@/app/app/actions'
import { AVOID, DIRECTIONS, STRENGTHS, STRICTNESS, type Preferences } from '@/lib/candidate/profile'
import { OptionList } from './chips'
import { ProfileForm } from './profile-form'

type Answers = Pick<Preferences, 'direction' | 'strictness' | 'strengths' | 'avoid'>

const QUESTIONS = [
  { key: 'direction', prompt: "What best describes what you're looking for next?", options: DIRECTIONS, multi: false },
  { key: 'strictness', prompt: 'How focused should we be when showing you jobs?', options: STRICTNESS, multi: false },
  { key: 'strengths', prompt: 'In your best roles, what did you spend most of your time on?', options: STRENGTHS, multi: true, max: 2 },
  { key: 'avoid', prompt: 'Anything we should steer clear of?', options: AVOID, multi: true, optional: true },
] as const

/** Questions first (one per screen, quick), then the full profile review that completes onboarding. */
export function OnboardingFlow({ initial, parseNotice }: { initial: SaveProfileInput; parseNotice: string | null }) {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Answers>({
    direction: initial.preferences.direction,
    strictness: initial.preferences.strictness,
    strengths: initial.preferences.strengths,
    avoid: initial.preferences.avoid,
  })

  if (step >= QUESTIONS.length) {
    return (
      <div className="animate-in fade-in duration-300">
        <button onClick={() => setStep(QUESTIONS.length - 1)} className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900">
          <ArrowLeft className="size-4" /> Back to questions
        </button>
        <h1 className="font-hunt text-3xl font-bold text-black">Check your profile</h1>
        <p className="mb-8 mt-2 text-gray-600">This is everything we match on. The more accurate it is, the better your matches.</p>
        {parseNotice && <p className="mb-6 rounded-xl bg-amber-50 p-4 text-sm text-amber-800">{parseNotice}</p>}
        <ProfileForm
          mode="onboarding"
          fromResume={!parseNotice && !!initial.profile.headline}
          initial={{ ...initial, preferences: { ...initial.preferences, ...answers } }}
        />
      </div>
    )
  }

  const q = QUESTIONS[step]
  const value = ((answers[q.key] ?? []) as string[] | string)
  const selected = Array.isArray(value) ? value : value ? [value] : []
  const canContinue = ('optional' in q && q.optional) || selected.length > 0
  const set = (next: string[]) => setAnswers((a) => ({ ...a, [q.key]: q.multi ? next : (next[0] ?? null) }))

  return (
    <div key={step} className="animate-in fade-in slide-in-from-right-4 duration-300">
      {step === 0 && (
        <div className="mb-8 rounded-2xl border border-gray-100 bg-gray-50 p-6">
          <h2 className="font-hunt text-xl font-bold text-black">A few quick questions</h2>
          <p className="mt-1 text-gray-600">Your resume shows where you&apos;ve been. These tell us what you want next and how picky to be.</p>
        </div>
      )}
      <p className="mb-2 text-sm font-medium text-primary">
        Question {step + 1} of {QUESTIONS.length}
      </p>
      <h2 className="mb-2 font-hunt text-2xl font-bold text-black md:text-3xl">{q.prompt}</h2>
      <p className="mb-6 text-sm text-gray-500">{q.multi ? ('max' in q ? `Pick up to ${q.max}` : 'Pick any that apply') : '\u00a0'}</p>
      <OptionList options={q.options} value={selected} onChange={set} multi={q.multi} max={'max' in q ? q.max : undefined} />
      <div className="mt-8 flex items-center gap-4">
        {step > 0 && (
          <button onClick={() => setStep(step - 1)} className="flex items-center gap-2 px-5 py-3 text-gray-600 hover:text-gray-900">
            <ArrowLeft className="size-4" /> Back
          </button>
        )}
        <button
          onClick={() => setStep(step + 1)}
          disabled={!canContinue}
          className={`flex flex-1 items-center justify-center gap-2 rounded-full px-6 py-3.5 font-semibold transition-colors ${
            canContinue ? 'bg-primary text-white shadow-lg shadow-orange-500/25 hover:bg-orange-600' : 'cursor-not-allowed bg-gray-200 text-gray-400'
          }`}
        >
          {step === QUESTIONS.length - 1 ? (selected.length ? 'Continue' : 'Nothing to avoid') : 'Continue'}
          <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  )
}
