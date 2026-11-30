'use client'

import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { retryParse, suggestPaths, type SaveProfileInput } from '@/app/app/actions'
import { Input } from '@/components/ui/input'
import type { CareerPath } from '@/lib/candidate/paths'
import {
  applyTrack,
  AVOID,
  defaultPreferences,
  DIRECTIONS,
  emptyProfile,
  readProfile,
  STRENGTHS,
  STRICTNESS,
  TRACKS,
  WORKPLACE_LABELS,
  WORKPLACE_PREFS,
  type Preferences,
  type ResumeProfile,
} from '@/lib/candidate/profile'
import { createClient } from '@/lib/supabase/client'
import { OptionList } from './chips'
import { ProfileForm } from './profile-form'
import { ResumeUpload } from './resume-upload'

type Answers = Pick<Preferences, 'direction' | 'strictness' | 'strengths' | 'avoid' | 'track' | 'workplaces' | 'targetRole'>

/**
 * Where the resume is. 'idle' means there isn't one (filling in by hand). Reading takes a while, so it runs
 * in the background while the person answers questions, and the flow only waits for it at the very end.
 */
type Parse = { status: 'idle' | 'pending' | 'parsed' | 'failed'; profile: ResumeProfile | null; error: string | null }

export interface OnboardingInitial extends SaveProfileInput {
  parse: Parse
  /** `stalled`: an earlier read never finished, so it is tried again as soon as they arrive. */
  resume: { exists: boolean; stalled: boolean }
}

const POLL_MS = 2000
/** A read that takes this long died with its function; stop waiting and let them fill in the profile. */
const GIVE_UP_MS = 120_000
const TIMEOUT_MESSAGE = 'Reading your resume took too long. Try again below, or fill in your profile yourself.'

type Question =
  | { key: 'direction' | 'track' | 'strictness' | 'strengths' | 'workplaces' | 'avoid'; prompt: string; hint?: string; options: readonly { id: string; label: string }[]; multi: boolean; max?: number; optional?: boolean; other?: { label: string; placeholder: string } }
  | { key: 'targetRole'; prompt: string; hint?: string; placeholder: string; text: true; optional: true }

/**
 * One per screen. Every question is something a job listing can answer (title, level, whether it manages
 * people, the day-to-day work, where it is, what the description says), because a listing is all we'll have to
 * compare against. We deliberately don't ask about company size, culture or growth: listings don't show them.
 */
const QUESTIONS: readonly Question[] = [
  {
    key: 'direction',
    prompt: "What best describes what you're looking for next?",
    options: DIRECTIONS,
    multi: false,
    other: { label: 'Looking for next', placeholder: 'e.g. move into a product role' },
  },
  {
    key: 'targetRole',
    prompt: 'If the right job came up, what would it be called?',
    hint: "Optional. A title, or just a direction. If you're not sure, we'll suggest options based on your background.",
    placeholder: 'e.g. Staff engineer, Head of product, Data scientist',
    text: true,
    optional: true,
  },
  { key: 'track', prompt: 'Do you want to lead people in your next role?', options: TRACKS, multi: false, other: { label: 'On leading people', placeholder: 'e.g. tech lead, but no performance reviews' } },
  { key: 'strengths', prompt: 'What do you want to spend most of your time doing?', options: STRENGTHS, multi: true, max: 2, other: { label: 'Wants to spend their time on', placeholder: 'e.g. working directly with customers' } },
  {
    key: 'workplaces',
    prompt: 'Where are you happy to work from?',
    hint: 'Pick any that apply. We only show jobs that fit.',
    options: WORKPLACE_PREFS.map((id) => ({ id, label: WORKPLACE_LABELS[id] })),
    multi: true,
  },
  { key: 'avoid', prompt: 'Anything in a job description that would put you off?', hint: 'We check each listing for these. If it doesn\'t say, we won\'t assume.', options: AVOID, multi: true, optional: true, other: { label: 'Put off by', placeholder: 'e.g. sales-led culture, heavy meetings' } },
  { key: 'strictness', prompt: 'How focused should we be when showing you jobs?', options: STRICTNESS, multi: false },
]

export function OnboardingFlow({ userId, initial }: { userId: string; initial: OnboardingInitial }) {
  const started = initial.parse.status !== 'idle' || !!initial.parse.profile
  const [step, setStep] = useState(started ? 0 : -1)
  const [parse, setParse] = useState<Parse>(initial.parse)
  const [answers, setAnswers] = useState<Answers>({
    direction: initial.preferences.direction,
    strictness: initial.preferences.strictness,
    strengths: initial.preferences.strengths,
    avoid: initial.preferences.avoid,
    track: initial.preferences.track,
    workplaces: initial.preferences.workplaces,
    targetRole: initial.preferences.targetRole,
  })
  // Typed "Other" answers by question. They're passed on as notes, so they reach the ranker and stay editable on the review page.
  const [others, setOthers] = useState<Record<string, string | null>>({})
  const [paths, setPaths] = useState<CareerPath[] | null>(null)
  const askedPaths = useRef('')
  const [hasResume, setHasResume] = useState(initial.resume.exists)
  const [retrying, setRetrying] = useState(false)
  const autoRetried = useRef(false)

  const readAgain = () => {
    setRetrying(true)
    setParse({ status: 'pending', profile: null, error: null })
    retryParse()
      .then((r) => !r.ok && setParse({ status: 'failed', profile: null, error: r.message }))
      .catch(() => setParse({ status: 'failed', profile: null, error: 'We could not start reading your resume. Try uploading it again.' }))
      .finally(() => setRetrying(false))
  }

  // A read that died on an earlier visit shouldn't leave them with an empty form; try the resume they already gave us.
  useEffect(() => {
    if (autoRetried.current || !initial.resume.stalled) return
    autoRetried.current = true
    readAgain()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Poll the candidate row straight from the browser (one round trip, no page render, no server action queue).
  useEffect(() => {
    // While a retry is still being recorded the row can show the old failure; wait for it to say pending first.
    if (parse.status !== 'pending' || retrying) return
    const supabase = createClient()
    const deadline = Date.now() + GIVE_UP_MS
    let stopped = false
    const tick = async () => {
      const { data } = await supabase.from('candidates').select('parse_status, parse_error, parsed_profile').eq('user_id', userId).maybeSingle()
      if (stopped) return
      if (data?.parse_status === 'parsed') return setParse({ status: 'parsed', profile: readProfile(data.parsed_profile), error: null })
      if (data?.parse_status === 'failed') return setParse({ status: 'failed', profile: null, error: data.parse_error })
      if (Date.now() > deadline) setParse({ status: 'failed', profile: null, error: TIMEOUT_MESSAGE })
    }
    const id = setInterval(tick, POLL_MS)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [parse.status, retrying, userId])

  const questionsDone = step >= QUESTIONS.length
  const profile = parse.profile
  const otherNotes = QUESTIONS.flatMap((qq) => {
    const text = 'other' in qq && qq.other ? others[qq.key]?.trim() : ''
    return text && 'other' in qq && qq.other ? [`${qq.other.label}: ${text}`] : []
  }).join('\n')

  // Once we know both where they've been and where they want to go, work out where the two line up.
  useEffect(() => {
    if (!questionsDone || !profile?.headline) return
    const { direction, strengths, track, avoid, targetRole } = answers
    const preferences = { direction, strengths, track, avoid, targetRole: targetRole.trim(), notes: otherNotes }
    // Going back and changing an answer asks again; the same answers never do.
    const key = JSON.stringify(preferences)
    if (askedPaths.current === key) return
    askedPaths.current = key
    setPaths(null)
    suggestPaths({ profile, preferences })
      .then((r) => askedPaths.current === key && setPaths(r.paths))
      .catch(() => askedPaths.current === key && setPaths([]))
  }, [questionsDone, profile, answers, otherNotes])

  if (step < 0) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
        <div className="mb-8 text-center">
          <h1 className="font-hunt text-3xl font-bold text-black md:text-4xl">Let&apos;s start with your background</h1>
          <p className="mt-4 text-lg leading-relaxed text-gray-600">
            Upload your resume and we&apos;ll read it the way a great recruiter would. While we do, we&apos;ll ask what you want next. No resume? You can add your experience by hand.
          </p>
        </div>
        <ResumeUpload
          userId={userId}
          onUploaded={() => {
            setHasResume(true)
            setParse({ status: 'pending', profile: null, error: null })
            setStep(0)
          }}
          onSkip={() => {
            setParse({ status: 'idle', profile: emptyProfile(), error: null })
            setStep(0)
          }}
        />
      </div>
    )
  }

  if (questionsDone) {
    if (parse.status === 'pending') {
      return (
        <div className="animate-in fade-in py-10 text-center duration-300">
          <Loader2 className="mx-auto mb-6 size-10 animate-spin text-primary" />
          <h1 className="font-hunt text-2xl font-bold text-black">Finishing reading your resume…</h1>
          <p className="mt-3 text-gray-600">Nearly there. Your answers are saved, so this is the last wait.</p>
          <button
            className="mt-8 text-sm font-medium text-primary hover:underline"
            onClick={() => setParse({ status: 'idle', profile: emptyProfile(), error: null })}
          >
            Skip and fill in my profile myself
          </button>
        </div>
      )
    }
    const reviewProfile = profile ?? emptyProfile()
    const fallback = defaultPreferences(reviewProfile)
    // Only people who chose to fill it in themselves get the manual wording; a failed read gets the retry card below.
    const manual = parse.status === 'idle' && !reviewProfile.headline && !reviewProfile.experience.length
    const notice = parse.status === 'failed' ? (parse.error ?? TIMEOUT_MESSAGE) : null
    return (
      <div className="animate-in fade-in duration-300">
        <button onClick={() => setStep(QUESTIONS.length - 1)} className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900">
          <ArrowLeft className="size-4" /> Back to questions
        </button>
        <h1 className="font-hunt text-3xl font-bold text-black">{manual ? 'Tell us about your background' : 'Check your profile'}</h1>
        <p className="mb-8 mt-2 text-gray-600">
          {manual
            ? 'We match on what you put here, so the more specific you are, the better your matches. Start with a headline and your last few roles.'
            : 'This is everything we match on. The more accurate it is, the better your matches.'}
        </p>
        {notice && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="font-medium text-amber-900">We couldn&apos;t read your resume</p>
            <p className="mt-1 text-sm text-amber-800">{notice}</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {hasResume && (
                <button
                  type="button"
                  disabled={retrying}
                  onClick={readAgain}
                  className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  Try reading it again
                </button>
              )}
              <span className="text-sm text-amber-800">{hasResume ? 'or upload a different file:' : 'Upload your resume:'}</span>
            </div>
            <div className="mt-3">
              <ResumeUpload
                userId={userId}
                compact
                onUploaded={() => {
                  setHasResume(true)
                  setParse({ status: 'pending', profile: null, error: null })
                }}
              />
            </div>
          </div>
        )}
        <ProfileForm
          mode="onboarding"
          fromResume={parse.status === 'parsed' && !!reviewProfile.headline}
          suggestions={reviewProfile.headline ? paths : undefined}
          initial={{
            fullName: initial.fullName ?? reviewProfile.fullName,
            profile: reviewProfile,
            preferences: {
              ...initial.preferences,
              roleFamilies: initial.preferences.roleFamilies.length ? initial.preferences.roleFamilies : fallback.roleFamilies,
              seniorities: applyTrack(initial.preferences.seniorities.length ? initial.preferences.seniorities : fallback.seniorities, answers.track),
              ...answers,
              notes: [initial.preferences.notes, otherNotes].filter(Boolean).join('\n').slice(0, 600),
            },
          }}
        />
      </div>
    )
  }

  const q = QUESTIONS[step]
  const isText = 'text' in q
  const textValue = answers.targetRole
  const selected = isText ? [] : (() => {
    const v = answers[q.key] as string[] | string | null
    return Array.isArray(v) ? v : v ? [v] : []
  })()
  const otherText = !isText && q.other ? (others[q.key] ?? null) : null
  const otherFilled = !!otherText?.trim()
  const canContinue = ('optional' in q && q.optional) || (isText ? !!textValue.trim() : selected.length > 0 || otherFilled)
  const set = (next: string[]) => {
    if (isText) return
    setAnswers((a) => ({ ...a, [q.key]: q.multi ? next : (next[0] ?? null) }))
    // One answer only: picking a listed option replaces a typed one.
    if (!q.multi) setOthers((o) => ({ ...o, [q.key]: null }))
  }
  const setOther = (value: string | null) => {
    if (isText) return
    setOthers((o) => ({ ...o, [q.key]: value }))
    if (value !== null && !q.multi) setAnswers((a) => ({ ...a, [q.key]: null }))
  }
  const next = () => canContinue && setStep(step + 1)
  const lastLabel = q.key === 'avoid' && !selected.length && !otherFilled ? 'Nothing to avoid' : q.key === 'targetRole' && !textValue.trim() ? 'Not sure yet' : 'Continue'

  return (
    <div key={step} className="animate-in fade-in slide-in-from-right-4 duration-300">
      {step === 0 && (
        <div className="mb-8 flex items-start gap-4 rounded-2xl border border-gray-100 bg-gray-50 p-6">
          <div className="min-w-0 flex-1">
            <h2 className="font-hunt text-xl font-bold text-black">A few quick questions</h2>
            <p className="mt-1 text-gray-600">Your resume shows where you&apos;ve been. These tell us where you want to go, so we can find roles that fit both.</p>
          </div>
        </div>
      )}
      <div className="mb-2 flex items-center justify-between gap-4">
        <p className="text-sm font-medium text-primary">
          Question {step + 1} of {QUESTIONS.length}
        </p>
        <ParseBadge parse={parse} />
      </div>
      <h2 className="mb-2 font-hunt text-2xl font-bold text-black md:text-3xl">{q.prompt}</h2>
      <p className="mb-6 text-sm text-gray-500">
        {q.hint ?? (!isText && q.multi ? (q.max ? `Pick up to ${q.max}` : 'Pick any that apply') : '\u00a0')}
      </p>
      {isText ? (
        <Input
          autoFocus
          value={textValue}
          maxLength={120}
          placeholder={q.placeholder}
          onChange={(e) => setAnswers((a) => ({ ...a, targetRole: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && next()}
          className="h-14 rounded-xl border-2 px-4 text-base"
        />
      ) : (
        <OptionList
          options={q.options}
          value={selected}
          onChange={set}
          multi={q.multi}
          max={q.max}
          other={q.other ? { value: otherText, onChange: setOther, placeholder: q.other.placeholder } : undefined}
        />
      )}
      <div className="mt-8 flex items-center gap-4">
        <button
          onClick={() => setStep(step - 1)}
          className={`items-center gap-2 px-5 py-3 text-gray-600 hover:text-gray-900 ${step > 0 || (!started && parse.status === 'idle') ? 'flex' : 'hidden'}`}
        >
          <ArrowLeft className="size-4" /> Back
        </button>
        <button
          onClick={next}
          disabled={!canContinue}
          className={`flex flex-1 items-center justify-center gap-2 rounded-full px-6 py-3.5 font-semibold transition-colors ${
            canContinue ? 'bg-primary text-white shadow-lg shadow-orange-500/25 hover:bg-orange-600' : 'cursor-not-allowed bg-gray-200 text-gray-400'
          }`}
        >
          {lastLabel}
          <ArrowRight className="size-4" />
        </button>
      </div>
    </div>
  )
}

/** Small live status so the questions never feel like busywork while the resume is being read. */
function ParseBadge({ parse }: { parse: Parse }) {
  if (parse.status === 'pending')
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
        <Loader2 className="size-3.5 animate-spin text-primary" /> Reading your resume
      </span>
    )
  if (parse.status === 'parsed')
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-green-700">
        <Check className="size-3.5" strokeWidth={3} /> Resume read
      </span>
    )
  return null
}
