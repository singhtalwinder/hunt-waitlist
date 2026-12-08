'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  emptyEducationRow,
  emptyExperienceRow,
  MAX_EDUCATION,
  type EducationRow,
  type ExperienceRow,
} from '@/lib/candidate/history'
import { MonthField } from './month-field'

const textarea =
  'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'

function Labelled({ label, optional, children }: { label: string; optional?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-gray-600">
        {label}
        {optional && <span className="font-normal text-gray-400"> (optional)</span>}
      </Label>
      {children}
    </div>
  )
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="rounded-md p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600">
      <Trash2 className="size-4" />
    </button>
  )
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
      <Plus className="size-4" /> {children}
    </button>
  )
}

/**
 * Work history is required, and this is the one way around it. Picking it again, or adding a role, goes back to a normal
 * history. Fresh graduates are matched on their education and what they are aiming for.
 */
export function FreshGraduateBar({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return on ? (
    <div className="rounded-xl border border-green-200 bg-green-50 p-4">
      <p className="text-sm font-medium text-green-900">You&apos;re a fresh graduate</p>
      <p className="mt-1 text-sm text-green-800">We&apos;ll look for entry-level roles that fit your education and what you&apos;re aiming for.</p>
      <button type="button" onClick={() => onChange(false)} className="mt-2 text-sm font-medium text-primary hover:underline">
        I have work history to add
      </button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-gray-300 bg-gray-50/60 p-4">
      <p className="text-sm text-gray-600">No work history yet?</p>
      <button
        type="button"
        onClick={() => onChange(true)}
        className="rounded-full border border-gray-300 bg-white px-4 py-1.5 text-sm font-medium text-gray-800 transition-colors hover:border-primary hover:text-primary"
      >
        I&apos;m a fresh graduate
      </button>
    </div>
  )
}

export function ExperienceEditor({
  experience,
  onExperience,
  strict = false,
}: {
  experience: ExperienceRow[]
  onExperience: (rows: ExperienceRow[]) => void
  /** Onboarding: title, company, dates and what they did are all required. */
  strict?: boolean
}) {
  const setExp = (i: number, patch: Partial<ExperienceRow>) => onExperience(experience.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div>
      <div className="space-y-4">
        {experience.map((row, i) => (
          <div key={i} className="overflow-visible rounded-xl border border-gray-200 bg-gray-50/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-medium text-gray-800">{row.title.trim() || row.company.trim() || `Role ${i + 1}`}</p>
              <RemoveButton onClick={() => onExperience(experience.filter((_, j) => j !== i))} label={`Remove role ${i + 1}`} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Labelled label="Job title">
                <Input value={row.title} maxLength={120} onChange={(e) => setExp(i, { title: e.target.value })} placeholder="Backend engineer" />
              </Labelled>
              <Labelled label="Company">
                <Input value={row.company} maxLength={120} onChange={(e) => setExp(i, { company: e.target.value })} placeholder="Acme" />
              </Labelled>
              <Labelled label="Start">
                <MonthField value={row.start} onChange={(start) => setExp(i, { start })} max={row.current ? undefined : row.end || undefined} required={strict} placeholder="Mar 2021" />
              </Labelled>
              <Labelled label="End">
                <MonthField
                  value={row.current ? '' : row.end}
                  disabled={row.current}
                  onChange={(end) => setExp(i, { end })}
                  min={row.start || undefined}
                  required={strict && !row.current}
                  placeholder={row.current ? 'Present' : 'Jun 2023'}
                />
              </Labelled>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                className="size-4 accent-orange-500"
                checked={row.current}
                onChange={(e) => setExp(i, { current: e.target.checked, end: e.target.checked ? '' : row.end })}
              />
              I work here now
            </label>
            <div className="mt-4">
              <Labelled label="What you did there" optional={!strict}>
                <textarea
                  rows={3}
                  className={textarea}
                  value={row.highlights}
                  onChange={(e) => setExp(i, { highlights: e.target.value })}
                  placeholder={'Built the payments ledger in Go and Postgres\nCut checkout latency by 40%'}
                />
              </Labelled>
            </div>
          </div>
        ))}
      </div>
      <div className={experience.length ? 'mt-4' : ''}>
        <AddButton onClick={() => onExperience([...experience, emptyExperienceRow()])}>{experience.length ? 'Add another role' : 'Add a role'}</AddButton>
      </div>
    </div>
  )
}

export function EducationEditor({
  education,
  onEducation,
  labelled = false,
}: {
  education: EducationRow[]
  onEducation: (rows: EducationRow[]) => void
  labelled?: boolean
}) {
  const setEdu = (i: number, patch: Partial<EducationRow>) => onEducation(education.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div>
      {labelled && <Label className="text-sm font-medium text-gray-800">Education</Label>}
      <div className={labelled ? 'mt-3 space-y-3' : 'space-y-3'}>
        {education.map((row, i) => (
          <div key={i} className="overflow-visible rounded-xl border border-gray-200 bg-gray-50/60 p-4">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-medium text-gray-800">{row.school.trim() || row.degree.trim() || `Education ${i + 1}`}</p>
              <RemoveButton onClick={() => onEducation(education.filter((_, j) => j !== i))} label={`Remove education ${i + 1}`} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Labelled label="School" optional>
                <Input value={row.school} maxLength={160} onChange={(e) => setEdu(i, { school: e.target.value })} placeholder="University of Leeds" />
              </Labelled>
              <Labelled label="Degree or course" optional>
                <Input value={row.degree} maxLength={160} onChange={(e) => setEdu(i, { degree: e.target.value })} placeholder="BSc Computer Science" />
              </Labelled>
              <Labelled label="Start" optional>
                <MonthField value={row.start} onChange={(start) => setEdu(i, { start })} max={row.current ? undefined : row.end || undefined} placeholder="Sep 2018" />
              </Labelled>
              <Labelled label="End" optional>
                <MonthField
                  value={row.current ? '' : row.end}
                  disabled={row.current}
                  onChange={(end) => setEdu(i, { end })}
                  min={row.start || undefined}
                  placeholder={row.current ? 'Present' : 'Jun 2022'}
                />
              </Labelled>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-gray-600">
              <input
                type="checkbox"
                className="size-4 accent-orange-500"
                checked={row.current}
                onChange={(e) => setEdu(i, { current: e.target.checked, end: e.target.checked ? '' : row.end })}
              />
              I study here now
            </label>
          </div>
        ))}
      </div>
      {education.length < MAX_EDUCATION && (
        <div className={education.length ? 'mt-3' : labelled ? 'mt-2' : ''}>
          <AddButton onClick={() => onEducation([...education, emptyEducationRow()])}>{education.length ? 'Add another' : 'Add education'}</AddButton>
        </div>
      )}
    </div>
  )
}

/**
 * Work history and education as plain rows. Used for people filling their profile in by hand and for fixing
 * what the resume reader got wrong. Rows hold strings while typing; `fromExperienceRows` checks them on save.
 */
export function HistoryEditor({
  experience,
  onExperience,
  education,
  onEducation,
}: {
  experience: ExperienceRow[]
  onExperience: (rows: ExperienceRow[]) => void
  education: EducationRow[]
  onEducation: (rows: EducationRow[]) => void
}) {
  return (
    <div className="space-y-8">
      <ExperienceEditor experience={experience} onExperience={onExperience} />
      <EducationEditor education={education} onEducation={onEducation} labelled />
    </div>
  )
}
