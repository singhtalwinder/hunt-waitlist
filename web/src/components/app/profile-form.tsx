'use client'

import { Loader2, Sparkles } from 'lucide-react'
import { useState, useTransition } from 'react'
import posthog from 'posthog-js'
import { completeOnboarding, saveProfile, type SaveProfileInput } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AVOID,
  CAREER_CHANGE,
  COMPANY_TYPES,
  DIRECTIONS,
  EMPLOYMENT_TYPES,
  RELOCATION,
  SPONSORSHIP,
  ROLE_FAMILY_LABELS,
  STRENGTHS,
  STRICTNESS,
  TRACKS,
  WORKPLACE_LABELS,
  WORKPLACE_PREFS,
  wantsOffice,
  wantsRemote,
} from '@/lib/candidate/profile'
import type { CareerPath } from '@/lib/candidate/paths'
import { ROLE_FAMILIES, SENIORITIES } from '@/lib/engine/classify'
import { fromEducationRows, fromExperienceRows, toEducationRows, toExperienceRows, type EducationRow, type ExperienceRow } from '@/lib/candidate/history'
import { ChipGroup } from './chips'
import { CountryPicker } from './country-picker'
import { LanguagePicker } from './language-picker'
import { SalaryField } from './salary-field'
import { TitlePicker } from './title-picker'
import { FreshGraduateBar, HistoryEditor } from './history-editor'

const SENIORITY_LABELS: Record<(typeof SENIORITIES)[number], string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  manager: 'Manager',
  director: 'Director',
  executive: 'Executive',
}

const toOptions = <T extends string>(ids: readonly T[], labels: Record<T, string>) => ids.map((id) => ({ id, label: labels[id] }))
const seniorityOptions = toOptions(SENIORITIES, SENIORITY_LABELS)
const familyOptions = toOptions(ROLE_FAMILIES.filter((f) => f !== 'other'), ROLE_FAMILY_LABELS)
const workplaceOptions = toOptions(WORKPLACE_PREFS, WORKPLACE_LABELS)

function Section({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
      <h2 className="font-hunt text-lg font-bold text-black">{title}</h2>
      {hint && <p className="mt-1 text-sm text-gray-500">{hint}</p>}
      <div className="mt-5 space-y-5">{children}</div>
    </section>
  )
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="space-y-2">
      <Label className="text-sm font-medium text-gray-800">{label}</Label>
      {children}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </div>
  )
}

const textarea =
  'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'

const PATH_KIND: Record<CareerPath['kind'], string> = { 'next-step': 'Natural next step', stretch: 'A step up', pivot: 'A change of direction' }

/**
 * Paths the model found where their history and what they want line up. Picking one adds its kind of role and
 * level to the filters below (and only removes what it added), so it is a shortcut, not a separate setting.
 * `null` means still working it out; `undefined` hides the section.
 */
function PathSuggestions({ paths, selected, onToggle }: { paths: CareerPath[] | null; selected: string[]; onToggle: (p: CareerPath) => void }) {
  if (paths && !paths.length) return null
  return (
    <section id="paths" className="scroll-mt-24 rounded-2xl border border-orange-200 bg-orange-50/50 p-6">
      <h2 className="flex items-center gap-2 font-hunt text-lg font-bold text-black">
        <Sparkles className="size-4 text-primary" /> Where we think you fit
      </h2>
      <p className="mt-1 text-sm text-gray-600">Your background and what you told us, side by side. Pick the ones you&apos;d like to see jobs for.</p>
      {paths === null ? (
        <p className="mt-5 flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="size-4 animate-spin text-primary" /> Working out your best paths…
        </p>
      ) : (
        <div className="mt-5 space-y-3">
          {paths.map((p) => {
            const on = selected.includes(p.title)
            return (
              <button
                key={p.title}
                type="button"
                aria-pressed={on}
                onClick={() => onToggle(p)}
                className={`w-full rounded-xl border-2 bg-white p-4 text-left transition-colors ${on ? 'border-primary' : 'border-gray-200 hover:border-gray-300'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-gray-900">{p.title}</span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-600">{PATH_KIND[p.kind]}</span>
                </div>
                <p className="mt-1.5 text-sm text-gray-600">{p.why}</p>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}

export function ProfileForm({
  initial,
  mode,
  fromResume = false,
  suggestions,
}: {
  initial: SaveProfileInput
  mode: 'onboarding' | 'edit'
  fromResume?: boolean
  suggestions?: CareerPath[] | null
}) {
  const [fullName, setFullName] = useState(initial.fullName ?? '')
  const [profile, setProfile] = useState(initial.profile)
  const [prefs, setPrefs] = useState(initial.preferences)
  const [skillsText, setSkillsText] = useState(initial.profile.skills.join(', '))
  const [experience, setExperience] = useState<ExperienceRow[]>(() => toExperienceRows(initial.profile.experience))
  const [education, setEducation] = useState<EducationRow[]>(() => toEducationRows(initial.profile.education))
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, start] = useTransition()
  // title -> what picking it added to the filters, so un-picking undoes exactly that.
  const [picked, setPicked] = useState<Record<string, { family: boolean; level: boolean }>>({})

  const setP = <K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) => setProfile((p) => ({ ...p, [key]: value }))
  const setPref = <K extends keyof typeof prefs>(key: K, value: (typeof prefs)[K]) => setPrefs((p) => ({ ...p, [key]: value }))

  const togglePath = (p: CareerPath) => {
    const prev = picked[p.title]
    if (prev) {
      setPicked((x) => Object.fromEntries(Object.entries(x).filter(([title]) => title !== p.title)))
      setPrefs((x) => ({
        ...x,
        roleFamilies: prev.family ? x.roleFamilies.filter((f) => f !== p.roleFamily) : x.roleFamilies,
        seniorities: prev.level ? x.seniorities.filter((l) => l !== p.seniority) : x.seniorities,
        targetRoles: x.targetRoles.filter((t) => t !== p.title),
      }))
      return
    }
    setPicked((x) => ({ ...x, [p.title]: { family: !prefs.roleFamilies.includes(p.roleFamily), level: !!prefs.seniorities.length && !prefs.seniorities.includes(p.seniority) } }))
    setPrefs((x) => ({
      ...x,
      roleFamilies: x.roleFamilies.includes(p.roleFamily) ? x.roleFamilies : [...x.roleFamilies, p.roleFamily],
      // An empty level list already means every level.
      seniorities: !x.seniorities.length || x.seniorities.includes(p.seniority) ? x.seniorities : [...x.seniorities, p.seniority],
      targetRoles: x.targetRoles.includes(p.title) ? x.targetRoles : [...x.targetRoles, p.title],
    }))
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const skills = [...new Set(skillsText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))].slice(0, 30)
    const history = fromExperienceRows(experience)
    if (!history.ok) return setResult({ ok: false, message: history.message })
    if (!history.value.length && !prefs.freshGraduate) {
      return setResult({ ok: false, message: "Add your work history, or tell us you're a fresh graduate." })
    }
    const schools = fromEducationRows(education)
    if (!schools.ok) return setResult({ ok: false, message: schools.message })
    const payload: SaveProfileInput = {
      fullName: fullName.trim() || null,
      profile: { ...profile, skills, experience: history.value, education: schools.value, roleFamilies: profile.roleFamilies.length ? profile.roleFamilies : prefs.roleFamilies.slice(0, 3) },
      preferences: { ...prefs, freshGraduate: prefs.freshGraduate && !history.value.length },
    }
    if (!payload.profile.headline.trim()) return setResult({ ok: false, message: 'Add a one-line headline so we know what you do.' })
    if (!prefs.homeCountry) return setResult({ ok: false, message: 'Tell us which country you live in.' })
    if (!prefs.workplaces.length) return setResult({ ok: false, message: 'Pick at least one way of working.' })
    if (wantsOffice(prefs)) {
      if (!(prefs.homePlace ?? profile.location)?.trim()) return setResult({ ok: false, message: 'Tell us which city or region you live in.' })
      if (!prefs.relocation) return setResult({ ok: false, message: 'Tell us whether you would move for an on-site or hybrid job.' })
      if (prefs.relocation === 'international' && !prefs.relocateCountries.length) return setResult({ ok: false, message: 'Pick the countries you would move to.' })
    }
    start(async () => {
      if (mode === 'onboarding') posthog.capture('onboarding_completed')
      const res = mode === 'onboarding' ? await completeOnboarding(payload) : await saveProfile(payload)
      setResult(res)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Section id="about" title="About you" hint={mode === 'onboarding' && fromResume ? "Here's what we took from your resume. Fix anything we got wrong." : undefined}>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Name">
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" />
          </Field>
          <Field label="Based in" hint="City, state or region. It tells a job near you from one that means moving.">
            <Input
              value={prefs.homePlace ?? profile.location ?? ''}
              onChange={(e) => {
                setP('location', e.target.value || null)
                setPref('homePlace', e.target.value || null)
              }}
              placeholder="Austin, Texas"
            />
          </Field>
        </div>
        <Field label="Headline">
          <Input value={profile.headline} onChange={(e) => setP('headline', e.target.value)} placeholder="Backend engineer, 6 years, payments and infrastructure" />
        </Field>
        <Field label="Summary" hint="What you're best at, in a few sentences. This is what we match on.">
          <textarea rows={3} className={textarea} value={profile.summary} onChange={(e) => setP('summary', e.target.value)} />
        </Field>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Current level">
            <select
              className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
              value={profile.seniority}
              onChange={(e) => setP('seniority', e.target.value as typeof profile.seniority)}
            >
              {seniorityOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Years of experience">
            <Input
              type="number"
              min={0}
              max={60}
              value={profile.yearsExperience ?? ''}
              onChange={(e) => setP('yearsExperience', e.target.value === '' ? null : Number(e.target.value))}
            />
          </Field>
        </div>
        <Field label="Skills" hint="Comma separated, most important first.">
          <textarea rows={2} className={textarea} value={skillsText} onChange={(e) => setSkillsText(e.target.value)} placeholder="TypeScript, Postgres, Kubernetes, payments" />
        </Field>
        <Field label="Languages" hint="Spoken and written, not programming languages. Used when a job asks for one.">
          <LanguagePicker value={profile.languages} onChange={(v) => setP('languages', v)} />
        </Field>
      </Section>

      <Section
        id="work-history"
        title="Work history"
        hint={
          mode === 'onboarding' && !fromResume
            ? 'Your last few roles are the best signal we have. Add what you can; a rough date is fine.'
            : 'Most recent first. Rough dates are fine.'
        }
      >
        <FreshGraduateBar on={prefs.freshGraduate && !experience.some((r) => r.title.trim() || r.company.trim())} onChange={(on) => setPref('freshGraduate', on)} />
        <HistoryEditor experience={experience} onExperience={setExperience} education={education} onEducation={setEducation} />
      </Section>

      {suggestions !== undefined && <PathSuggestions paths={suggestions} selected={Object.keys(picked)} onToggle={togglePath} />}

      <Section id="preferences" title="What you want next">
        <Field label="Titles you want" hint="Optional. Pick as many as you like from the titles we've collected, or type your own. Include ones you're heading towards, even if they're not what you do today.">
          <TitlePicker value={prefs.targetRoles} onChange={(v) => setPref('targetRoles', v)} placeholder="Staff engineer, Head of product…" />
        </Field>
        <Field label="Are you changing careers?" hint="If you're moving into a new field, we look at what carries over instead of only roles like your last one.">
          <ChipGroup options={CAREER_CHANGE} value={prefs.careerChange ? [prefs.careerChange] : []} max={1} onChange={(v) => setPref('careerChange', v[0] ?? null)} />
        </Field>
        <Field label="Kinds of role" hint="Optional. Leave empty to match on your experience instead of a job family.">
          <ChipGroup options={familyOptions} value={prefs.roleFamilies} onChange={(v) => setPref('roleFamilies', v)} />
        </Field>
        <Field label="Levels" hint="Leave empty to see every level.">
          <ChipGroup options={seniorityOptions} value={prefs.seniorities} onChange={(v) => setPref('seniorities', v)} />
        </Field>
        <Field label="Kinds of organisation" hint="Optional. We use this to rank jobs, not to hide them.">
          <ChipGroup options={COMPANY_TYPES} value={prefs.companyTypes} onChange={(v) => setPref('companyTypes', v)} />
        </Field>
        <Field label="Country you live in">
          <CountryPicker
            max={1}
            value={prefs.homeCountry ? [prefs.homeCountry] : []}
            onChange={(v) => setPref('homeCountry', v[0] ?? null)}
            placeholder="Search for your country…"
          />
        </Field>
        <Field label="How do you want to work?" hint="Hybrid needs you to live near the office, so it is treated like on-site.">
          <ChipGroup options={workplaceOptions} value={prefs.workplaces} onChange={(v) => setPref('workplaces', v)} />
        </Field>
        {wantsOffice(prefs) && (
          <Field label="Would you move for an on-site or hybrid job?" hint="If not, we only show on-site and hybrid jobs in your city or region.">
            <ChipGroup options={RELOCATION} value={prefs.relocation ? [prefs.relocation] : []} max={1} onChange={(v) => setPref('relocation', v[0] ?? null)} />
          </Field>
        )}
        {wantsOffice(prefs) && prefs.relocation === 'international' && (
          <Field label="Which countries would you move to?">
            <CountryPicker value={prefs.relocateCountries} onChange={(v) => setPref('relocateCountries', v)} />
          </Field>
        )}
        {wantsRemote(prefs) && (
          <Field label="Which countries' remote jobs should we show?" hint="Jobs in your time zone rank as strong matches. The rest still show, as stretches. Leave empty for your own country.">
            <CountryPicker
              value={prefs.remoteCountries}
              onChange={(v) => setPref('remoteCountries', v)}
              suggested={prefs.homeCountry && prefs.homeCountry !== 'OTHER' ? { id: prefs.homeCountry, hint: 'where you live' } : null}
            />
          </Field>
        )}
        <Field label="Visa sponsorship" hint="We rank down jobs that say they can't sponsor. We don't hide them.">
          <ChipGroup options={SPONSORSHIP} value={prefs.sponsorship ? [prefs.sponsorship] : []} max={1} onChange={(v) => setPref('sponsorship', v[0] ?? null)} />
        </Field>
        <Field label="Kind of employment" hint="Leave empty for any.">
          <ChipGroup options={EMPLOYMENT_TYPES} value={prefs.employmentTypes} onChange={(v) => setPref('employmentTypes', v)} />
        </Field>
        <Field label="Annual salary expectation" hint="Optional. Yearly, before tax. Used as a floor where the job lists a salary; pay in other currencies is converted to yours.">
          <SalaryField
            amount={prefs.minSalary}
            currency={prefs.salaryCurrency ?? 'USD'}
            onAmount={(n) =>
              setPrefs((p) => ({ ...p, minSalary: n, salaryCurrency: n ? (p.salaryCurrency ?? 'USD') : p.salaryCurrency }))
            }
            onCurrency={(code) => setPref('salaryCurrency', code)}
          />
        </Field>
      </Section>

      <Section id="matching" title="How picky should we be?">
        <Field label="Direction">
          <ChipGroup options={DIRECTIONS} value={prefs.direction ? [prefs.direction] : []} max={1} onChange={(v) => setPref('direction', v[0] ?? null)} />
        </Field>
        <Field label="Match strictness">
          <ChipGroup options={STRICTNESS} value={[prefs.strictness]} max={1} onChange={(v) => v[0] && setPref('strictness', v[0])} />
        </Field>
        <Field label="What you want to spend your time on (up to 2)">
          <ChipGroup options={STRENGTHS} value={prefs.strengths} max={2} onChange={(v) => setPref('strengths', v)} />
        </Field>
        <Field label="Do you want to lead people?">
          <ChipGroup options={TRACKS} value={prefs.track ? [prefs.track] : []} max={1} onChange={(v) => setPref('track', v[0] ?? null)} />
        </Field>
        <Field label="Avoid" hint="We check each job description for these. If a listing doesn't say, we won't assume.">
          <ChipGroup options={AVOID} value={prefs.avoid} onChange={(v) => setPref('avoid', v)} />
        </Field>
        <Field label="Anything else?" hint="Dealbreakers, must-haves, the kind of team you want.">
          <textarea
            rows={3}
            maxLength={600}
            className={textarea}
            value={prefs.notes}
            onChange={(e) => setPref('notes', e.target.value)}
            placeholder="No on-call. Want a small team shipping product. Visa sponsorship needed for the US."
          />
        </Field>
      </Section>

      <div className="sticky bottom-4 flex items-center gap-4 rounded-2xl border border-gray-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <p className={`flex-1 text-sm ${result && !result.ok ? 'text-red-600' : 'text-gray-500'}`}>
          {result?.message ?? (mode === 'onboarding' ? 'You can change all of this later.' : 'Saving refreshes your matches.')}
        </p>
        <Button type="submit" disabled={pending} className="rounded-full px-6">
          {pending ? 'Saving…' : mode === 'onboarding' ? 'Find my matches' : 'Save'}
        </Button>
      </div>
    </form>
  )
}
