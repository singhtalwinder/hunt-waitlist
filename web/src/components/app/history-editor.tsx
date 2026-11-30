'use client'

import { Plus, Trash2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  emptyEducationRow,
  emptyExperienceRow,
  MAX_EDUCATION,
  MAX_EXPERIENCE,
  type EducationRow,
  type ExperienceRow,
} from '@/lib/candidate/history'

const textarea =
  'w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-gray-600">{label}</Label>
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
  const setExp = (i: number, patch: Partial<ExperienceRow>) => onExperience(experience.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const setEdu = (i: number, patch: Partial<EducationRow>) => onEducation(education.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div className="space-y-8">
      <div>
        <div className="space-y-4">
          {experience.map((row, i) => (
            <div key={i} className="rounded-xl border border-gray-200 bg-gray-50/60 p-4">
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
                  <Input value={row.start} maxLength={20} onChange={(e) => setExp(i, { start: e.target.value })} placeholder="Mar 2021" />
                </Labelled>
                <Labelled label="End">
                  <Input
                    value={row.current ? '' : row.end}
                    disabled={row.current}
                    maxLength={20}
                    onChange={(e) => setExp(i, { end: e.target.value })}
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
                <Labelled label="What you did there (optional, one per line, up to 4)">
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
        {experience.length < MAX_EXPERIENCE ? (
          <div className={experience.length ? 'mt-4' : ''}>
            <AddButton onClick={() => onExperience([...experience, emptyExperienceRow()])}>{experience.length ? 'Add another role' : 'Add a role'}</AddButton>
          </div>
        ) : (
          <p className="mt-3 text-xs text-gray-500">That&apos;s the most we can use. Keep your {MAX_EXPERIENCE} most recent roles.</p>
        )}
      </div>

      <div>
        <Label className="text-sm font-medium text-gray-800">Education</Label>
        <div className="mt-3 space-y-3">
          {education.map((row, i) => (
            <div key={i} className="flex items-end gap-3">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                <Labelled label="School">
                  <Input value={row.school} maxLength={160} onChange={(e) => setEdu(i, { school: e.target.value })} placeholder="University of Leeds" />
                </Labelled>
                <Labelled label="Degree or course (optional)">
                  <Input value={row.degree} maxLength={160} onChange={(e) => setEdu(i, { degree: e.target.value })} placeholder="BSc Computer Science" />
                </Labelled>
              </div>
              <RemoveButton onClick={() => onEducation(education.filter((_, j) => j !== i))} label={`Remove education ${i + 1}`} />
            </div>
          ))}
        </div>
        {education.length < MAX_EDUCATION && (
          <div className={education.length ? 'mt-3' : 'mt-2'}>
            <AddButton onClick={() => onEducation([...education, emptyEducationRow()])}>{education.length ? 'Add another' : 'Add education'}</AddButton>
          </div>
        )}
      </div>
    </div>
  )
}
