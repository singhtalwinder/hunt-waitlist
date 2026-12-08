'use client'

import { ArrowLeft, ArrowRight, Check, Loader2, Minus, Plus } from 'lucide-react'
import { isRedirectError } from 'next/dist/client/components/redirect-error'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import posthog from 'posthog-js'
import { completeOnboarding, retryParse, type SaveProfileInput } from '@/app/app/actions'
import { setAppNavForced } from '@/app/app/nav'
import { capture } from '@/components/app/track-once'
import { Input } from '@/components/ui/input'
import {
  applyCareerChange,
  applyTrack,
  AVOID,
  CAREER_CHANGE,
  COMPANY_TYPES,
  COUNTRIES,
  defaultPreferences,
  DIRECTIONS,
  EMPLOYMENT_TYPES,
  emptyProfile,
  hasProfileContent,
  normalizeLanguages,
  onboardingNeedsLanguages,
  onboardingNeedsSalary,
  readProfile,
  RELOCATION,
  SPONSORSHIP,
  STRENGTHS,
  STRICTNESS,
  TRACKS,
  wantedRoleFamilies,
  wantsOffice,
  wantsRemote,
  WORKPLACE_LABELS,
  WORKPLACE_PREFS,
  type Preferences,
  type ResumeProfile,
} from '@/lib/candidate/profile'
import { countryFromName } from '@/lib/candidate/countries'
import {
  emptyExperienceRow,
  fromEducationRows,
  fromExperienceRows,
  headlineFromExperience,
  toEducationRows,
  toExperienceRows,
  type EducationRow,
  type ExperienceRow,
} from '@/lib/candidate/history'
import { countriesFromText } from '@/lib/engine/location'
import { createClient } from '@/lib/supabase/client'
import { OptionList } from './chips'
import { CountryPicker } from './country-picker'
import { LanguagePicker } from './language-picker'
import { SalaryField } from './salary-field'
import { prefetchTitles, TitlePicker } from './title-picker'
import { EducationEditor, ExperienceEditor, FreshGraduateBar } from './history-editor'
import { MatchProgressView } from './match-progress'
import { ProfileForm } from './profile-form'
import { ResumeUpload } from './resume-upload'

type Answers = Pick<
  Preferences,
  | 'direction' | 'strictness' | 'strengths' | 'avoid' | 'track' | 'workplaces'
  | 'careerChange' | 'companyTypes' | 'homeCountry' | 'homePlace' | 'relocation' | 'relocateCountries' | 'remoteCountries' | 'freshGraduate' | 'sponsorship' | 'employmentTypes' | 'minSalary' | 'salaryCurrency' | 'targetRoles'
>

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

function guessHomeCountry(profile: ResumeProfile | null | undefined): string | null {
  if (!profile?.location) return null
  return countriesFromText(profile.location).find((code) => COUNTRIES.some((c) => c.id === code)) ?? countryFromName(profile.location)
}

const POLL_MS = 2000
/** A read that takes this long died with its function; stop waiting and let them fill in the profile. */
const GIVE_UP_MS = 120_000
const TIMEOUT_MESSAGE = 'Reading your resume took too long. Try again below, or fill in your profile yourself.'
/** Brief pause after they hand us a PDF, then the questions — the file keeps uploading in the background. */
const RESUME_HANDOFF_MS = 700

type Option = { id: string; label: string }
type Common = { prompt: string; hint?: string; section: string; optional?: boolean; when?: (a: Answers) => boolean }
type ChoiceKey = 'direction' | 'careerChange' | 'track' | 'strengths' | 'companyTypes' | 'workplaces' | 'relocation' | 'sponsorship' | 'employmentTypes' | 'avoid' | 'strictness'
type Question =
  | (Common & { kind: 'choice'; key: ChoiceKey; options: readonly Option[]; multi: boolean; max?: number; other?: { label: string; placeholder: string } })
  | (Common & { kind: 'titles'; key: 'targetRole'; placeholder: string })
  | (Common & { kind: 'select'; key: 'homeCountry'; options: readonly Option[] })
  | (Common & { kind: 'text'; key: 'homePlace'; placeholder: string })
  | (Common & { kind: 'countries'; key: 'relocateCountries' | 'remoteCountries' })
  | (Common & { kind: 'languages'; key: 'languages' })
  | (Common & { kind: 'salary'; key: 'minSalary' })

/**
 * One per screen, in the order a recruiter would ask: where you're headed, what kind of organisation, where
 * you can work, the terms, then dealbreakers. Most of these become filters on what a listing says (level,
 * country, employment type, pay). Organisation type and visa needs can't be read off a listing reliably, so
 * they guide how the model ranks instead of hiding jobs. Kind of work is inferred from history, not asked —
 * a chip list of fields boxed people in.
 */
const QUESTIONS: readonly Question[] = [
  {
    kind: 'choice',
    section: 'Where you are headed',
    key: 'direction',
    prompt: "What best describes what you're looking for next?",
    options: DIRECTIONS,
    multi: false,
    other: { label: 'Looking for next', placeholder: 'e.g. move into a product role' },
  },
  {
    kind: 'choice',
    section: 'Where you are headed',
    key: 'careerChange',
    prompt: 'Are you changing careers?',
    hint: "Moving into a new field? We'll look at what carries over instead of only roles like your last one.",
    options: CAREER_CHANGE,
    multi: false,
  },
  {
    kind: 'titles',
    section: 'Where you are headed',
    key: 'targetRole',
    prompt: 'If the right job came up, what would it be called?',
    hint: "Pick from titles we've collected, or type your own. Include ones you're heading towards, even if they're not what you do today.",
    placeholder: 'Staff engineer, Head of product…',
    optional: true,
  },
  {
    kind: 'choice',
    section: 'Where you are headed',
    key: 'track',
    prompt: 'Do you want to lead people in your next role?',
    options: TRACKS,
    multi: false,
    other: { label: 'On leading people', placeholder: 'e.g. tech lead, but no performance reviews' },
  },
  {
    kind: 'choice',
    section: 'Where you are headed',
    key: 'strengths',
    prompt: 'What do you want to spend most of your time doing?',
    options: STRENGTHS,
    multi: true,
    max: 2,
    other: { label: 'Wants to spend their time on', placeholder: 'e.g. working directly with customers' },
  },
  {
    kind: 'choice',
    section: 'The organisation',
    key: 'companyTypes',
    prompt: 'What kinds of organisation appeal to you?',
    hint: 'Pick any that apply. We use this to rank jobs, not to hide them.',
    options: COMPANY_TYPES,
    multi: true,
    optional: true,
  },
  {
    kind: 'select',
    section: 'Where you can work',
    key: 'homeCountry',
    prompt: 'Where do you live?',
    hint: 'So we can tell a job near you from one that means moving.',
    options: COUNTRIES,
  },
  {
    kind: 'choice',
    section: 'Where you can work',
    key: 'workplaces',
    prompt: 'How are you happy to work?',
    hint: 'Pick any that apply. Hybrid needs you near the office, so we treat it like on-site.',
    options: WORKPLACE_PREFS.map((id) => ({ id, label: WORKPLACE_LABELS[id] })),
    multi: true,
  },
  {
    kind: 'text',
    section: 'Where you can work',
    key: 'homePlace',
    prompt: 'Which city or region do you live in?',
    hint: 'A city, state or province. It is how we tell an on-site or hybrid job near you from one that means moving.',
    placeholder: 'Austin, Texas',
    when: (a) => wantsOffice(a),
  },
  {
    kind: 'choice',
    section: 'Where you can work',
    key: 'relocation',
    prompt: 'Would you move for an on-site or hybrid job?',
    hint: "If not, we only show on-site and hybrid jobs in your city or region.",
    options: RELOCATION,
    multi: false,
    when: (a) => wantsOffice(a),
  },
  {
    kind: 'countries',
    section: 'Where you can work',
    key: 'relocateCountries',
    prompt: 'Which countries would you move to?',
    hint: 'Pick every country you would consider. On-site and hybrid jobs there are open to you.',
    when: (a) => wantsOffice(a) && a.relocation === 'international',
  },
  {
    kind: 'countries',
    section: 'Where you can work',
    key: 'remoteCountries',
    prompt: "Which countries' remote jobs should we show?",
    hint: 'Remote jobs in your time zone rank as strong matches. The rest still show, as stretches. Leave blank for your own country only.',
    optional: true,
    when: (a) => wantsRemote(a),
  },
  {
    kind: 'choice',
    section: 'Where you can work',
    key: 'sponsorship',
    prompt: 'Will you need visa sponsorship?',
    hint: "We won't hide jobs, but we'll rank down ones that say they can't sponsor.",
    options: SPONSORSHIP,
    multi: false,
    optional: true,
  },
  {
    kind: 'choice',
    section: 'The terms',
    key: 'employmentTypes',
    prompt: 'What kind of employment are you after?',
    hint: 'Pick any that apply. Leave it blank for any.',
    options: EMPLOYMENT_TYPES,
    multi: true,
    optional: true,
  },
  {
    kind: 'languages',
    section: 'The terms',
    key: 'languages',
    prompt: 'Which languages can you work in?',
    hint: 'Spoken and written, not programming languages. We use this when a job asks for one. English is fine on its own.',
  },
  {
    kind: 'salary',
    section: 'The terms',
    key: 'minSalary',
    prompt: 'What is your annual salary expectation?',
    hint: 'Yearly, before tax. We use it as a floor on jobs that list their pay, with a little room.',
    optional: true,
  },
  {
    kind: 'choice',
    section: 'Dealbreakers',
    key: 'avoid',
    prompt: 'Anything in a job description that would put you off?',
    hint: "We check each listing for these. If it doesn't say, we won't assume.",
    options: AVOID,
    multi: true,
    optional: true,
    other: { label: 'Put off by', placeholder: 'e.g. sales-led culture, heavy meetings' },
  },
  { kind: 'choice', section: 'Dealbreakers', key: 'strictness', prompt: 'How focused should we be when showing you jobs?', options: STRICTNESS, multi: false },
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
    targetRoles: initial.preferences.targetRoles,
    careerChange: initial.preferences.careerChange,
    companyTypes: initial.preferences.companyTypes,
    homeCountry: initial.preferences.homeCountry ?? guessHomeCountry(initial.parse.profile),
    homePlace: initial.preferences.homePlace ?? initial.parse.profile?.location ?? null,
    relocation: initial.preferences.relocation,
    relocateCountries: initial.preferences.relocateCountries,
    remoteCountries: initial.preferences.remoteCountries,
    freshGraduate: initial.preferences.freshGraduate,
    sponsorship: initial.preferences.sponsorship,
    employmentTypes: initial.preferences.employmentTypes,
    minSalary: initial.preferences.minSalary,
    salaryCurrency: initial.preferences.salaryCurrency,
  })
  const [languages, setLanguages] = useState<string[]>(() => initial.parse.profile?.languages ?? [])
  // Distinguishes "we haven't asked yet" from "they said no minimum", so a late resume read can't overwrite a skip.
  const [salaryAnswered, setSalaryAnswered] = useState(false)
  const [resumeWaitSkip, setResumeWaitSkip] = useState(false)
  // Typed "Other" answers by question. They're passed on as notes, so they reach the ranker and stay editable on the review page.
  const [others, setOthers] = useState<Record<string, string | null>>({})
  const [saveError, setSaveError] = useState<string | null>(null)
  const saving = useRef(false)
  const [hasResume, setHasResume] = useState(initial.resume.exists)
  const [experience, setExperience] = useState<ExperienceRow[]>(() => {
    const rows = toExperienceRows(initial.parse.profile?.experience ?? [])
    return rows.length ? rows : [emptyExperienceRow()]
  })
  const [education, setEducation] = useState<EducationRow[]>(() => toEducationRows(initial.parse.profile?.education ?? []))
  const [headline, setHeadline] = useState(() => initial.parse.profile?.headline ?? '')
  const [summary, setSummary] = useState(() => initial.parse.profile?.summary ?? '')
  const [yearsExperience, setYearsExperience] = useState<number | null>(() => initial.parse.profile?.yearsExperience ?? null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [resumeHandoff, setResumeHandoff] = useState(false)
  const autoRetried = useRef(false)
  const seenSteps = useRef(new Set<string>())
  const handoffTimer = useRef<number | null>(null)
  // Which way the last move went, so a screen slides in from the side you are heading toward.
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const go = (to: number) => {
    setDirection(to < step ? 'back' : 'forward')
    setStep(to)
  }
  const enter = direction === 'back' ? 'step-enter-back' : 'step-enter-forward'

  useEffect(() => {
    prefetchTitles()
  }, [])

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
    void tick()
    const id = setInterval(tick, POLL_MS)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [parse.status, retrying, userId])

  const profile = parse.profile
  // Fill from the resume once it lands, unless they already answered these themselves.
  useEffect(() => {
    if (!profile) return
    // The resume is an external result arriving late: copying it into the answers is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLanguages((l) => normalizeLanguages([...l, ...profile.languages]))
    setAnswers((a) => {
      const home = a.homeCountry ?? guessHomeCountry(profile)
      const place = a.homePlace ?? profile.location ?? null
      if (salaryAnswered) return home === a.homeCountry && place === a.homePlace ? a : { ...a, homeCountry: home, homePlace: place }
      return {
        ...a,
        homeCountry: home,
        homePlace: place,
        minSalary: a.minSalary ?? profile.desiredSalary ?? null,
        salaryCurrency: a.salaryCurrency ?? profile.desiredSalaryCurrency ?? a.salaryCurrency,
      }
    })
  }, [profile, salaryAnswered])

  // No file and nothing being read: they chose to type their history, so those screens come before the questions.
  const collectingHistory = !hasResume && parse.status === 'idle'
  const historyCount = collectingHistory ? 3 : 0
  // Their resume usually says where they live, so the question starts as a confirmation. Their own pick always wins.
  const resolved: Answers = answers
  // Some questions only apply given earlier answers.
  const visible = QUESTIONS.filter((qq) => !qq.when || qq.when(resolved))
  const questionIndex = step - historyCount
  const questionsDone = questionIndex >= visible.length
  const totalSteps = historyCount + visible.length
  const needsAsk = (qq: Question) => {
    if (qq.kind === 'languages') return onboardingNeedsLanguages(profile, languages)
    if (qq.kind === 'salary') return onboardingNeedsSalary(profile, answers.minSalary, salaryAnswered)
    return true
  }
  const adjacentStep = (fromQuestionIndex: number, dir: 1 | -1) => {
    let i = fromQuestionIndex + dir
    while (i >= 0 && i < visible.length) {
      if (needsAsk(visible[i])) return historyCount + i
      i += dir
    }
    return dir > 0 ? historyCount + visible.length : historyCount - 1
  }
  // Resume landed with languages or a salary: jump past those questions instead of asking.
  useEffect(() => {
    if (step < historyCount || questionsDone) return
    const qq = visible[questionIndex]
    if (!qq || (qq.kind !== 'languages' && qq.kind !== 'salary') || needsAsk(qq)) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    go(adjacentStep(questionIndex, direction === 'back' ? -1 : 1))
    // Only when the resume read finishes, not when they type an answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parse.status, profile])
  useEffect(() => {
    const key =
      step < 0
        ? 'resume'
        : collectingHistory && step === 0
          ? 'about'
          : collectingHistory && step === 1
            ? 'experience'
            : collectingHistory && step === 2
              ? 'education'
              : questionsDone
              ? 'review'
              : (visible[questionIndex]?.key ?? `step_${step}`)
    if (seenSteps.current.has(key)) return
    seenSteps.current.add(key)
    capture('onboarding_step', { step: key, index: step })
    // Only the screen they have reached, not later filter changes on `visible`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, questionsDone])
  const otherNotes = QUESTIONS.flatMap((qq) => {
    const text = qq.kind === 'choice' && qq.other ? others[qq.key]?.trim() : ''
    return text && qq.kind === 'choice' && qq.other ? [`${qq.other.label}: ${text}`] : []
  }).join('\n')

  const parsedHistory = fromExperienceRows(experience)
  const typedRoles = parsedHistory.ok ? parsedHistory.value : []
  const parsedEducation = fromEducationRows(education)
  const typedProfile: ResumeProfile = {
    ...(profile ?? emptyProfile()),
    experience: typedRoles,
    education: parsedEducation.ok ? parsedEducation.value : [],
    headline: headline.trim() || headlineFromExperience(typedRoles),
    summary: summary.trim(),
    yearsExperience,
    languages: normalizeLanguages([...languages, ...(profile?.languages ?? [])]),
  }
  // A successful read wins; typed history is what we match on when they skipped the upload.
  const reviewProfile: ResumeProfile = {
    ...(parse.status === 'parsed' && profile && hasProfileContent(profile) ? profile : typedProfile),
    languages: typedProfile.languages,
  }
  const fallback = defaultPreferences(reviewProfile)
  const reviewPreferences: Preferences = {
    ...initial.preferences,
    ...resolved,
    // Kind of work is inferred from history and the titles they are aiming for, not asked.
    roleFamilies: wantedRoleFamilies(reviewProfile, {
      ...initial.preferences,
      ...resolved,
      targetRoles: answers.targetRoles.length ? answers.targetRoles : initial.preferences.targetRoles,
    }),
    seniorities: applyCareerChange(applyTrack(initial.preferences.seniorities.length ? initial.preferences.seniorities : fallback.seniorities, answers.track), answers.careerChange),
    // Relocation was never asked of someone who only wants remote work, so don't carry a stale answer.
    targetRoles: answers.targetRoles.length ? answers.targetRoles : initial.preferences.targetRoles,
    notes: [initial.preferences.notes, otherNotes].filter(Boolean).join('\n').slice(0, 600),
    minSalary: salaryAnswered ? answers.minSalary : (answers.minSalary ?? profile?.desiredSalary ?? null),
    salaryCurrency: answers.salaryCurrency ?? profile?.desiredSalaryCurrency ?? resolved.salaryCurrency,
  }

  // History (from a resume, or typed) plus the questions is enough to match on. The long form is only for a
  // missing or unreadable resume with nothing typed in yet.
  // Work history is required: from the resume or typed, unless they said they are a fresh graduate.
  const missingHistory = !reviewProfile.experience.length && !answers.freshGraduate
  const finishing = questionsDone && hasProfileContent(reviewProfile) && !missingHistory && parse.status !== 'pending' && parse.status !== 'failed' && !saveError
  useEffect(() => {
    if (!finishing || saving.current) return
    saving.current = true
    posthog.capture('onboarding_completed')
    completeOnboarding({ fullName: initial.fullName ?? reviewProfile.fullName, profile: reviewProfile, preferences: reviewPreferences })
      .then((r) => !r.ok && setSaveError(r.message))
      // A successful save ends in redirect(), which Next delivers as a rejected promise. That is the router taking over,
      // not a failure, so showing the error (and the whole review form) here only flashes it before the page changes.
      .catch((err) => !isRedirectError(err) && setSaveError('We could not save your profile. Check it below and try again.'))
    // Runs once when the answers and the read resume are both in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishing])

  const takeResume = () => {
    // History screens occupy the first steps only while they are typing; drop those once a file is in.
    const nextStep = collectingHistory && step >= historyCount ? step - historyCount : 0
    setHasResume(true)
    setParse({ status: 'pending', profile: null, error: null })
    if (step < 0) {
      setResumeHandoff(true)
      handoffTimer.current = window.setTimeout(() => {
        handoffTimer.current = null
        setResumeHandoff(false)
        go(nextStep)
      }, RESUME_HANDOFF_MS)
      return
    }
    go(nextStep)
  }

  const resumeFailed = (message: string) => {
    if (handoffTimer.current) {
      window.clearTimeout(handoffTimer.current)
      handoffTimer.current = null
    }
    setResumeHandoff(false)
    setParse({ status: 'failed', profile: null, error: message })
  }

  if (resumeHandoff) {
    return (
      <div className={`${enter} py-10 text-center`}>
        <Loader2 className="mx-auto mb-6 size-10 animate-spin text-primary" />
        <h1 className="font-hunt text-2xl font-bold text-black">Got it</h1>
        <p className="mt-3 text-gray-600">We&apos;ll read your resume while you answer a few questions.</p>
      </div>
    )
  }

  if (step < 0) {
    return (
      <div className={enter}>
        <div className="mb-5 text-center">
          <h1 className="font-hunt text-3xl font-bold text-black md:text-4xl">Let&apos;s start with your background</h1>
          <p className="mx-auto mt-3 max-w-lg text-base leading-relaxed text-gray-600">
            Upload your resume and we&apos;ll read it the way a great recruiter would. While we do, we&apos;ll ask what you want next.
          </p>
        </div>
        <ResumeUpload
          onUploaded={takeResume}
          onUploadError={resumeFailed}
          onSkip={() => {
            capture('resume_skipped')
            setParse({ status: 'idle', profile: emptyProfile(), error: null })
            go(0)
          }}
        />
      </div>
    )
  }

  if (collectingHistory && step >= 0 && step < historyCount) {
    const kind = step === 0 ? 'about' : step === 1 ? 'experience' : 'education'
    const continueHistory = () => {
      if (kind === 'about') {
        if (!headline.trim()) return setHistoryError('Add a one-line headline so we know what you do.')
        setHistoryError(null)
        return go(1)
      }
      if (kind === 'experience') {
        const history = fromExperienceRows(experience, { requireStart: true, requireHighlights: true })
        if (answers.freshGraduate) {
          setHistoryError(null)
          return go(2)
        }
        if (!history.ok) return setHistoryError(history.message)
        if (!history.value.length) return setHistoryError("Add at least one role, or tell us you're a fresh graduate.")
        setHistoryError(null)
        return go(2)
      }
      const schools = fromEducationRows(education)
      if (!schools.ok) return setHistoryError(schools.message)
      setHistoryError(null)
      go(historyCount)
    }
    const educationBlank = parsedEducation.ok && !parsedEducation.value.length
    return (
      <>
        <ProgressBar current={step + 1} total={totalSteps} />
        <div key={kind} className={enter}>
          <p className="mb-1.5 text-sm font-medium text-primary">
            Your background · {kind === 'experience' ? 'Work history' : kind === 'education' ? 'Education' : 'About you'}
            {kind === 'education' && !answers.freshGraduate ? <span className="font-normal text-gray-400"> · Optional</span> : null}
          </p>
          <h2 className="mb-1.5 font-hunt text-xl font-bold leading-tight text-black sm:text-2xl">
            {kind === 'experience' ? 'What have you been doing?' : kind === 'education' ? 'Any education to add?' : 'How should we introduce you?'}
          </h2>
          <p className="mb-4 text-sm text-gray-500">
            {kind === 'experience'
              ? 'Your last few roles are the best signal we have. Most recent first.'
              : kind === 'education'
                ? answers.freshGraduate
                  ? 'Your degree and what you studied are what we match on, so add them.'
                  : "School, university, a bootcamp — whatever you've got. Skip if you didn't go, or if you'd rather not say."
                : "A headline, a few sentences on what you're best at, and roughly how long you've been doing this. We match on this."}
          </p>
          {kind === 'experience' ? (
            <div className="space-y-4">
              <FreshGraduateBar on={answers.freshGraduate} onChange={(on) => { setHistoryError(null); setAnswers((a) => ({ ...a, freshGraduate: on })) }} />
              {!answers.freshGraduate && <ExperienceEditor strict experience={experience} onExperience={(rows) => { setHistoryError(null); setExperience(rows) }} />}
            </div>
          ) : kind === 'education' ? (
            <EducationEditor education={education} onEducation={(rows) => { setHistoryError(null); setEducation(rows) }} />
          ) : (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-gray-800" htmlFor="about-headline">Headline</label>
                <Input
                  id="about-headline"
                  value={headline}
                  maxLength={160}
                  placeholder="Backend engineer, 6 years, payments and infrastructure"
                  onChange={(e) => { setHistoryError(null); setHeadline(e.target.value) }}
                  className="h-12 rounded-xl border-2 px-4 text-base placeholder:text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-gray-800" htmlFor="about-summary">
                  Summary <span className="font-normal text-gray-400">(optional)</span>
                </label>
                <textarea
                  id="about-summary"
                  rows={4}
                  maxLength={800}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="What you're best at, in a few sentences."
                  className="w-full rounded-xl border-2 border-input bg-transparent px-4 py-3 text-base shadow-xs outline-none placeholder:text-sm focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                />
                <p className="text-xs text-gray-500">This is what we match on. Your roles come next.</p>
              </div>
              <div className="space-y-1.5">
                <p className="block text-sm font-medium text-gray-800">
                  Years of experience <span className="font-normal text-gray-400">(optional)</span>
                </p>
                <YearStepper value={yearsExperience} onChange={setYearsExperience} />
              </div>
            </div>
          )}
          {historyError && <p className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{historyError}</p>}
          <div className="mt-5 flex items-center gap-3">
            <button onClick={() => go(step - 1)} className="flex items-center gap-2 px-4 py-3 text-gray-600 transition-colors duration-200 hover:text-gray-900">
              <ArrowLeft className="size-4" /> Back
            </button>
            <button
              onClick={continueHistory}
              className="group flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white shadow-lg shadow-orange-500/25 transition-[background-color,color,box-shadow,transform] duration-300 ease-[var(--ease-out-expo)] hover:bg-orange-600 active:scale-[0.98]"
            >
              {kind === 'education' && educationBlank ? 'Skip for now' : 'Continue'}
              <ArrowRight className="size-4 transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover:translate-x-1" />
            </button>
          </div>
          <ResumeInstead onUploaded={takeResume} onUploadError={resumeFailed} />
        </div>
      </>
    )
  }

  if (finishing) return <FindingMatchesOverlay />

  if (questionsDone) {
    if (parse.status === 'pending') {
      return (
        <div className={`${enter} py-10 text-center`}>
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
    // Only people who chose to fill it in themselves get the manual wording; a failed read gets the retry card below.
    const manual = parse.status === 'idle' && !hasProfileContent(reviewProfile)
    const notice = parse.status === 'failed' ? (parse.error ?? TIMEOUT_MESSAGE) : null
    const historyNotice = !notice && parse.status !== 'idle' && missingHistory
    return (
      <div className={enter}>
        <button onClick={() => go(historyCount + visible.length - 1)} className="mb-6 inline-flex items-center gap-2 text-sm text-gray-500 transition-colors duration-200 hover:text-gray-900">
          <ArrowLeft className="size-4" /> Back to questions
        </button>
        <h1 className="font-hunt text-3xl font-bold text-black">{manual ? 'Tell us about your background' : 'Check your profile'}</h1>
        <p className="mb-8 mt-2 text-gray-600">
          {manual
            ? 'We match on what you put here, so the more specific you are, the better your matches. Start with a headline and your last few roles.'
            : 'This is everything we match on. The more accurate it is, the better your matches.'}
        </p>
        {saveError && <p className="mb-6 rounded-md bg-red-50 p-3 text-sm text-red-700">{saveError}</p>}
        {historyNotice && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="font-medium text-amber-900">We could not find any work history</p>
            <p className="mt-1 text-sm text-amber-800">Add your roles under Work history below, or tell us you&apos;re a fresh graduate. We match on it.</p>
          </div>
        )}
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
                compact
                onUploaded={() => {
                  setHasResume(true)
                  setParse({ status: 'pending', profile: null, error: null })
                }}
                onUploadError={resumeFailed}
              />
            </div>
          </div>
        )}
        <ProfileForm
          mode="onboarding"
          fromResume={parse.status === 'parsed' && !!reviewProfile.headline}
          initial={{
            fullName: initial.fullName ?? reviewProfile.fullName,
            profile: reviewProfile,
            preferences: reviewPreferences,
          }}
        />
      </div>
    )
  }

  const q = visible[questionIndex]
  const selected = q.kind === 'choice' ? (() => {
    const v = answers[q.key] as string[] | string | null
    return Array.isArray(v) ? v : v ? [v] : []
  })() : []
  const otherText = q.kind === 'choice' && q.other ? (others[q.key] ?? null) : null
  const otherFilled = !!otherText?.trim()
  const canContinue =
    !!q.optional ||
    (q.kind === 'titles'
      ? answers.targetRoles.length > 0
      : q.kind === 'text'
        ? !!answers[q.key]?.trim()
        : q.kind === 'select'
        ? !!answers.homeCountry
        : q.kind === 'languages'
          ? languages.length > 0
          : q.kind === 'salary'
            ? true
            : selected.length > 0 || otherFilled)
  const set = (next: string[]) => {
    if (q.kind !== 'choice') return
    setAnswers((a) => ({ ...a, [q.key]: q.multi ? next : (next[0] ?? null) }))
    // One answer only: picking a listed option replaces a typed one.
    if (!q.multi) setOthers((o) => ({ ...o, [q.key]: null }))
  }
  const setOther = (value: string | null) => {
    if (q.kind !== 'choice') return
    setOthers((o) => ({ ...o, [q.key]: value }))
    if (value !== null && !q.multi) setAnswers((a) => ({ ...a, [q.key]: null }))
  }
  const next = () => {
    if (!canContinue) return
    if (q.kind === 'salary') setSalaryAnswered(true)
    go(adjacentStep(questionIndex, 1))
  }
  const blank = q.kind === 'choice' ? !selected.length && !otherFilled : q.kind === 'countries' ? !answers[q.key].length : q.kind === 'text' ? !answers[q.key]?.trim() : q.kind === 'titles' ? !answers.targetRoles.length : q.kind === 'languages' ? !languages.length : q.kind === 'salary' ? !answers.minSalary : q.kind === 'select' ? !answers.homeCountry : false
  const lastLabel = !blank
    ? 'Continue'
    : ({
        avoid: 'Nothing to avoid',
        targetRole: 'Not sure yet',
        companyTypes: 'No preference',
        employmentTypes: 'Any kind',
        minSalary: "I'd rather not say",
        sponsorship: 'Skip',
        remoteCountries: 'Just my own country',
      } as Record<string, string>)[q.key] ?? 'Continue'
  // USD until they pick another. Job salaries in other currencies are converted to it.
  const currency = answers.salaryCurrency ?? 'USD'
  const waitingOnResume = hasResume && parse.status === 'pending' && !resumeWaitSkip && (q.kind === 'languages' || q.kind === 'salary')

  if (waitingOnResume) {
    return (
      <>
        <ProgressBar current={step + 1} total={totalSteps} />
        <div className={`${enter} py-10 text-center`}>
          <Loader2 className="mx-auto mb-6 size-10 animate-spin text-primary" />
          <h1 className="font-hunt text-2xl font-bold text-black">Checking your resume…</h1>
          <p className="mt-3 text-gray-600">If it lists languages or a salary, we&apos;ll use those. If not, we&apos;ll ask.</p>
          <div className="mt-8 flex flex-col items-center gap-3">
            <button className="text-sm font-medium text-primary hover:underline" onClick={() => setResumeWaitSkip(true)}>
              I&apos;ll answer this myself
            </button>
            <button onClick={() => go(adjacentStep(questionIndex, -1))} className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-gray-900">
              <ArrowLeft className="size-4" /> Back
            </button>
          </div>
        </div>
      </>
    )
  }

  return (
    <>
      {/* Outside the keyed screen below so the bar glides to its new width instead of restarting. */}
      <ProgressBar current={step + 1} total={totalSteps} />
      <div key={q.key} className={enter}>
        {questionIndex === 0 && (
          <div className="mb-4 rounded-xl border border-gray-100 bg-gray-50 px-4 py-3">
            <h2 className="font-hunt text-base font-bold text-black">A few quick questions</h2>
            <p className="mt-0.5 text-sm leading-snug text-gray-600">
              {collectingHistory
                ? "You've told us where you've been. These tell us where you want to go and what you can say yes to, so every match fits both."
                : "Your resume shows where you've been. These tell us where you want to go and what you can say yes to, so every match fits both."}
            </p>
          </div>
        )}
        <div className="mb-1.5 flex items-center justify-between gap-4">
          <p className="text-sm font-medium text-primary">
            {q.section}
            {q.optional ? <span className="font-normal text-gray-400"> · Optional</span> : null}
          </p>
          <ParseBadge parse={parse} />
        </div>
        <h2 className="mb-1.5 font-hunt text-xl font-bold leading-tight text-black sm:text-2xl">{q.prompt}</h2>
        <p className="mb-4 text-sm text-gray-500">{q.hint ?? (q.kind === 'choice' && q.multi ? (q.max ? `Pick up to ${q.max}` : 'Pick any that apply') : '\u00a0')}</p>
        {q.kind === 'titles' ? (
            <TitlePicker
              autoFocus
              size="lg"
              minChars={1}
              value={answers.targetRoles}
              onChange={(v) => setAnswers((a) => ({ ...a, targetRoles: v }))}
              placeholder={q.placeholder}
            />
        ) : q.kind === 'select' ? (
          <div className="fade-up">
            <CountryPicker
              autoFocus
              max={1}
              size="lg"
              value={answers.homeCountry ? [answers.homeCountry] : []}
              onChange={(v) => setAnswers((a) => ({ ...a, homeCountry: v[0] ?? null }))}
              placeholder="Search for your country…"
            />
          </div>
        ) : q.kind === 'text' ? (
          <div className="fade-up">
            <Input
              autoFocus
              value={answers[q.key] ?? ''}
              maxLength={120}
              placeholder={q.placeholder}
              onChange={(e) => setAnswers((a) => ({ ...a, [q.key]: e.target.value }))}
              onKeyDown={(e) => e.key === 'Enter' && next()}
              className="h-12 rounded-xl border-2 px-4 text-base placeholder:text-sm"
            />
          </div>
        ) : q.kind === 'countries' ? (
          <div className="fade-up">
            <CountryPicker
              value={answers[q.key]}
              onChange={(v) => setAnswers((a) => ({ ...a, [q.key]: v }))}
              suggested={resolved.homeCountry && resolved.homeCountry !== 'OTHER' ? { id: resolved.homeCountry, hint: 'where you live' } : null}
            />
          </div>
        ) : q.kind === 'languages' ? (
          <div className="fade-up">
            <LanguagePicker size="lg" value={languages} onChange={setLanguages} />
          </div>
        ) : q.kind === 'salary' ? (
          <div className="fade-up space-y-2">
            <SalaryField
              autoFocus
              size="lg"
              amount={answers.minSalary}
              currency={currency}
              onAmount={(n) => setAnswers((a) => ({ ...a, minSalary: n, salaryCurrency: a.salaryCurrency ?? 'USD' }))}
              onCurrency={(code) => setAnswers((a) => ({ ...a, salaryCurrency: code }))}
              onEnter={next}
            />
            <p className="text-xs text-gray-500">Jobs that list pay in another currency are converted to {currency}.</p>
          </div>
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
        <div className="mt-5 flex items-center gap-3">
          <button
            onClick={() => go(adjacentStep(questionIndex, -1))}
            className={`items-center gap-2 px-4 py-3 text-gray-600 transition-colors duration-200 hover:text-gray-900 ${step > 0 || (!started && parse.status === 'idle') ? 'flex' : 'hidden'}`}
          >
            <ArrowLeft className="size-4" /> Back
          </button>
          <button
            onClick={next}
            disabled={!canContinue}
            className={`group flex flex-1 items-center justify-center gap-2 rounded-full px-6 py-3 font-semibold transition-[background-color,color,box-shadow,transform] duration-300 ease-[var(--ease-out-expo)] ${
              canContinue ? 'bg-primary text-white shadow-lg shadow-orange-500/25 hover:bg-orange-600 active:scale-[0.98]' : 'cursor-not-allowed bg-gray-200 text-gray-400'
            }`}
          >
            {lastLabel}
            <ArrowRight className="size-4 transition-transform duration-300 ease-[var(--ease-out-expo)] group-enabled:group-hover:translate-x-1" />
          </button>
        </div>
        {collectingHistory && <ResumeInstead onUploaded={takeResume} onUploadError={resumeFailed} />}
      </div>
    </>
  )
}

/** Header height, so the skeleton sits in the same place it will on the matches page. */
function useHeaderHeight() {
  const [top, setTop] = useState(0)
  useLayoutEffect(() => {
    const header = document.querySelector('header')
    if (!header) return
    const update = () => setTop(header.getBoundingClientRect().height)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  return top
}

/**
 * Shown the moment onboarding can be saved, in the matches layout (nav, then the matching steps).
 * The save then redirects onto the same screen, so there is no blank "finding matches" card in between.
 */
function FindingMatchesOverlay() {
  const top = useHeaderHeight()
  useLayoutEffect(() => {
    setAppNavForced(true)
    return () => setAppNavForced(false)
  }, [])
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-10 overflow-y-auto bg-[#faf9f7]" style={{ top }}>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-5 sm:py-8">
        <MatchProgressView progress={null} poll={false} />
      </div>
    </div>,
    document.body,
  )
}

function YearStepper({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const n = value ?? 0
  const btn =
    'flex h-full w-12 shrink-0 items-center justify-center text-gray-500 transition-colors hover:bg-gray-50 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-30'
  return (
    <div className="flex h-12 w-full items-stretch overflow-hidden rounded-xl border-2 border-input bg-transparent focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
      <button type="button" aria-label="Fewer years" disabled={value == null} onClick={() => onChange(n <= 1 ? null : n - 1)} className={btn}>
        <Minus className="size-4" />
      </button>
      <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
        <input
          id="about-years"
          type="text"
          inputMode="numeric"
          aria-label="Years of experience"
          value={value == null ? '' : String(n)}
          placeholder="0"
          onChange={(e) => {
            const raw = e.target.value.trim()
            if (raw === '') return onChange(null)
            const parsed = Math.round(Number(raw))
            if (!Number.isFinite(parsed) || parsed < 0) return
            onChange(Math.min(60, parsed))
          }}
          className="w-[2.5ch] border-0 bg-transparent p-0 text-center text-sm font-semibold tabular-nums text-gray-900 outline-none placeholder:text-sm placeholder:font-normal placeholder:text-gray-400"
        />
        <span className="text-sm text-gray-500">{n === 1 ? 'year' : 'years'}</span>
      </div>
      <button type="button" aria-label="More years" disabled={value != null && n >= 60} onClick={() => onChange(value == null ? 1 : Math.min(60, n + 1))} className={btn}>
        <Plus className="size-4" />
      </button>
    </div>
  )
}

function ProgressBar({ current, total }: { current: number; total: number }) {
  return (
    <div className="mb-4 h-1 overflow-hidden rounded-full bg-gray-200" role="progressbar" aria-valuemin={1} aria-valuemax={total} aria-valuenow={current}>
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-700 ease-[var(--ease-out-expo)]"
        style={{ width: `${(current / total) * 100}%` }}
      />
    </div>
  )
}

/** Same upload control as the first screen, offered again so typing a history is never a trap. */
function ResumeInstead({ onUploaded, onUploadError }: { onUploaded: () => void; onUploadError?: (message: string) => void }) {
  return (
    <div className="mt-8">
      <div className="mb-3 flex items-center gap-3 text-xs uppercase tracking-wide text-gray-400">
        <span className="h-px flex-1 bg-gray-200" />
        or
        <span className="h-px flex-1 bg-gray-200" />
      </div>
      <p className="mb-3 text-center text-sm text-gray-500">Have a resume? We&apos;ll read it and fill this in.</p>
      <ResumeUpload compact onUploaded={onUploaded} onUploadError={onUploadError} />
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
