'use client'

import { useState, useTransition } from 'react'
import { completeOnboarding, saveProfile, type SaveProfileInput } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AVOID,
  DIRECTIONS,
  REGION_LABELS,
  REGIONS,
  ROLE_FAMILY_LABELS,
  STRENGTHS,
  STRICTNESS,
  WORKPLACE_PREFS,
} from '@/lib/candidate/profile'
import { ROLE_FAMILIES, SENIORITIES } from '@/lib/engine/classify'
import { ChipGroup } from './chips'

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
const regionOptions = toOptions(REGIONS, REGION_LABELS)
const workplaceOptions = toOptions(WORKPLACE_PREFS, { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' })

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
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

export function ProfileForm({ initial, mode, fromResume = false }: { initial: SaveProfileInput; mode: 'onboarding' | 'edit'; fromResume?: boolean }) {
  const [fullName, setFullName] = useState(initial.fullName ?? '')
  const [profile, setProfile] = useState(initial.profile)
  const [prefs, setPrefs] = useState(initial.preferences)
  const [skillsText, setSkillsText] = useState(initial.profile.skills.join(', '))
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [pending, start] = useTransition()

  const setP = <K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) => setProfile((p) => ({ ...p, [key]: value }))
  const setPref = <K extends keyof typeof prefs>(key: K, value: (typeof prefs)[K]) => setPrefs((p) => ({ ...p, [key]: value }))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const skills = [...new Set(skillsText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))].slice(0, 30)
    const payload: SaveProfileInput = {
      fullName: fullName.trim() || null,
      profile: { ...profile, skills, roleFamilies: profile.roleFamilies.length ? profile.roleFamilies : prefs.roleFamilies.slice(0, 3) },
      preferences: prefs,
    }
    if (!payload.profile.headline.trim()) return setResult({ ok: false, message: 'Add a one-line headline so we know what you do.' })
    if (!prefs.roleFamilies.length) return setResult({ ok: false, message: 'Pick at least one kind of role you want.' })
    if (!prefs.regions.length || !prefs.workplaces.length) return setResult({ ok: false, message: 'Pick at least one region and one way of working.' })
    start(async () => {
      const res = mode === 'onboarding' ? await completeOnboarding(payload) : await saveProfile(payload)
      setResult(res)
    })
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      <Section title="About you" hint={mode === 'onboarding' && fromResume ? "Here's what we took from your resume. Fix anything we got wrong." : undefined}>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field label="Name">
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your name" />
          </Field>
          <Field label="Based in">
            <Input value={profile.location ?? ''} onChange={(e) => setP('location', e.target.value || null)} placeholder="London, UK" />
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
        {profile.experience.length > 0 && (
          <div className="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">
            <p className="mb-2 font-medium text-gray-800">From your resume</p>
            <ul className="space-y-1">
              {profile.experience.slice(0, 5).map((x, i) => (
                <li key={i}>
                  {x.title} · {x.company}
                  {x.start && <span className="text-gray-400"> · {x.start}–{x.end ?? 'now'}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title="What you want next">
        <Field label="Kinds of role">
          <ChipGroup options={familyOptions} value={prefs.roleFamilies} onChange={(v) => setPref('roleFamilies', v)} />
        </Field>
        <Field label="Levels" hint="Leave empty to see every level.">
          <ChipGroup options={seniorityOptions} value={prefs.seniorities} onChange={(v) => setPref('seniorities', v)} />
        </Field>
        <Field label="Where">
          <ChipGroup options={regionOptions} value={prefs.regions} onChange={(v) => setPref('regions', v)} />
        </Field>
        <Field label="How">
          <ChipGroup options={workplaceOptions} value={prefs.workplaces} onChange={(v) => setPref('workplaces', v)} />
        </Field>
        <Field label="Minimum base salary" hint="Optional. Only used where the job lists a salary.">
          <div className="flex gap-2">
            <select
              className="h-9 rounded-md border border-input bg-transparent px-2 text-sm"
              value={prefs.salaryCurrency ?? ''}
              onChange={(e) => setPref('salaryCurrency', (e.target.value || null) as typeof prefs.salaryCurrency)}
            >
              <option value="">Select</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
            </select>
            <Input
              type="number"
              min={0}
              step={1000}
              className="max-w-48"
              value={prefs.minSalary ?? ''}
              onChange={(e) => setPref('minSalary', e.target.value === '' ? null : Math.round(Number(e.target.value)) || null)}
              placeholder="120000"
            />
          </div>
        </Field>
      </Section>

      <Section title="How picky should we be?">
        <Field label="Direction">
          <ChipGroup options={DIRECTIONS} value={prefs.direction ? [prefs.direction] : []} max={1} onChange={(v) => setPref('direction', v[0] ?? null)} />
        </Field>
        <Field label="Match strictness">
          <ChipGroup options={STRICTNESS} value={[prefs.strictness]} max={1} onChange={(v) => v[0] && setPref('strictness', v[0])} />
        </Field>
        <Field label="Where you do your best work (up to 2)">
          <ChipGroup options={STRENGTHS} value={prefs.strengths} max={2} onChange={(v) => setPref('strengths', v)} />
        </Field>
        <Field label="Avoid">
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
