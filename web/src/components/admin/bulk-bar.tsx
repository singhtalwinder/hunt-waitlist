'use client'

import { useActionState, useState } from 'react'
import type { ActionResult } from '@/app/admin/actions'
import { Button } from '@/components/ui/button'

export const BULK_FORM = 'pipeline-bulk'

interface BulkAction {
  id: string
  label: string
  hint: string
  confirm: boolean
}

interface BulkBarProps {
  action: (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>
  entity: string
  bucket: string
  reason: string
  q: string
  /** How many rows match the current filter (null when it is not known). */
  matching: number | null
  actions: BulkAction[]
}

/**
 * Applies one action to the rows ticked in the table (their checkboxes point at this form) or to everything matching the
 * filter, in batches of at most 500.
 */
export function BulkBar({ action, entity, bucket, reason, q, matching, actions }: BulkBarProps) {
  const [state, formAction, pending] = useActionState(action, null)
  const [scope, setScope] = useState<'ids' | 'matching'>('ids')
  const [chosen, setChosen] = useState(actions[0]?.id ?? '')
  if (!actions.length) return null
  const info = actions.find((a) => a.id === chosen)
  const all = matching == null ? 'all matching' : `all ${matching.toLocaleString()} matching${matching > 500 ? ' (first 500)' : ''}`

  return (
    <form
      id={BULK_FORM}
      action={formAction}
      onSubmit={(event) => {
        const form = event.currentTarget
        const ticked = form.ownerDocument.querySelectorAll(`input[name="ids"][form="${BULK_FORM}"]:checked`).length
        if (scope === 'ids' && !ticked) {
          event.preventDefault()
          window.alert('Tick some rows first, or choose “all matching”.')
          return
        }
        if (info?.confirm && !window.confirm(`${info.label}: ${scope === 'ids' ? `${ticked} selected` : all}?`)) event.preventDefault()
      }}
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 text-sm"
    >
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="bucket" value={bucket} />
      <input type="hidden" name="reason" value={reason} />
      <input type="hidden" name="q" value={q} />
      <span className="font-medium text-slate-700">For</span>
      <select name="scope" value={scope} onChange={(e) => setScope(e.target.value as 'ids' | 'matching')} className="h-8 rounded-md border border-slate-200 bg-white px-2">
        <option value="ids">the rows I ticked</option>
        <option value="matching">{all}</option>
      </select>
      <select name="action" value={chosen} onChange={(e) => setChosen(e.target.value)} className="h-8 rounded-md border border-slate-200 bg-white px-2">
        {actions.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
      <Button type="submit" size="sm" disabled={pending}>
        {pending ? 'Working…' : 'Apply'}
      </Button>
      {info && <span className="text-xs text-slate-500">{info.hint}</span>}
      {state && (
        <span className={`w-full text-xs ${state.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">
          {state.message}
        </span>
      )}
    </form>
  )
}

/** Ticks or clears every row's checkbox. */
export function SelectAll() {
  return (
    <input
      type="checkbox"
      aria-label="Select all rows"
      onChange={(e) => {
        const boxes = e.currentTarget.ownerDocument.querySelectorAll<HTMLInputElement>(`input[name="ids"][form="${BULK_FORM}"]`)
        boxes.forEach((box) => {
          box.checked = e.currentTarget.checked
        })
      }}
    />
  )
}
