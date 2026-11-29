'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import type { ActionResult } from '@/app/admin/actions'

interface ActionFormProps {
  action: (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>
  fields?: Record<string, string>
  label: string
  variant?: 'default' | 'outline' | 'secondary' | 'destructive' | 'ghost'
  size?: 'default' | 'sm'
  confirm?: string
  children?: React.ReactNode
}

/** A form that runs a server action and shows its result inline. */
export function ActionForm({ action, fields = {}, label, variant = 'outline', size = 'sm', confirm, children }: ActionFormProps) {
  const [state, formAction, pending] = useActionState(action, null)
  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault()
      }}
      className="flex flex-wrap items-center gap-2"
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <Button type="submit" variant={variant} size={size} disabled={pending}>
        {pending ? 'Working…' : label}
      </Button>
      {state && (
        <span className={`text-xs ${state.ok ? 'text-emerald-700' : 'text-red-600'}`} role="status">
          {state.message}
        </span>
      )}
    </form>
  )
}
