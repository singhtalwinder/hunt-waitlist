'use client'

import { useState, useTransition } from 'react'
import { deleteAccount, setEmailFrequency } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function EmailToggle({ frequency }: { frequency: 'weekly' | 'off' }) {
  const [value, setValue] = useState(frequency)
  const [pending, start] = useTransition()
  const on = value === 'weekly'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={pending}
      onClick={() => {
        const next = on ? 'off' : 'weekly'
        setValue(next)
        start(async () => {
          const res = await setEmailFrequency(next)
          if (!res.ok) setValue(on ? 'weekly' : 'off')
        })
      }}
      className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', on ? 'bg-primary' : 'bg-gray-300')}
    >
      <span className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
    </button>
  )
}

export function DeleteAccount() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  if (!open)
    return (
      <Button variant="outline" className="text-red-600 hover:text-red-700" onClick={() => setOpen(true)}>
        Delete account
      </Button>
    )
  return (
    <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm text-red-800">
        This permanently deletes your profile, resume, matches and subscription. Type <strong>delete</strong> to confirm.
      </p>
      <div className="flex flex-wrap gap-2">
        <Input value={text} onChange={(e) => setText(e.target.value)} className="max-w-40 bg-white" autoFocus />
        <Button
          variant="destructive"
          disabled={pending || text !== 'delete'}
          onClick={() =>
            start(async () => {
              const res = await deleteAccount(text)
              if (res && !res.ok) setError(res.message)
            })
          }
        >
          {pending ? 'Deleting…' : 'Delete everything'}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </Button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  )
}
