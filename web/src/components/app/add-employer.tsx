'use client'

import { Check, Minus, X } from 'lucide-react'
import { useId, useState, useTransition } from 'react'
import { submitEmployer } from '@/app/app/employer-actions'
import { RefreshPoller } from '@/components/app/refresh-poller'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { describeSubmission, isWorking, STUCK_AFTER_MS, submissionLabel, SUBMISSIONS_PER_DAY, type SubmissionView, type Tone } from '@/lib/candidate/employer-submissions'
import { cn } from '@/lib/utils'

const TONE_TEXT: Record<Tone, string> = {
  working: 'text-gray-500',
  good: 'text-green-800',
  neutral: 'text-gray-600',
  bad: 'text-red-700',
}

function StatusIcon({ tone }: { tone: Tone }) {
  if (tone === 'working') return <span className="mt-0.5 size-4 shrink-0 animate-spin rounded-full border-2 border-orange-100 border-t-primary" aria-hidden />
  const Icon = tone === 'good' ? Check : tone === 'bad' ? X : Minus
  const color = tone === 'good' ? 'bg-green-100 text-green-700' : tone === 'bad' ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-500'
  return (
    <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full', color)} aria-hidden>
      <Icon className="size-3" strokeWidth={3} />
    </span>
  )
}

/**
 * "Can't find the company you want to work for?" Paste a careers page; we check it in the background and track it if it has
 * readable jobs. Lists the person's own submissions with plain-language progress, and keeps refreshing while any is being checked.
 */
/** `now` comes from the server render so "taking longer than usual" is judged against a fresh clock after each refresh. */
export function AddEmployer({ submissions, left, now, compact = false }: { submissions: SubmissionView[]; left: number; now: number; compact?: boolean }) {
  const urlId = useId()
  const nameId = useId()
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const checking = submissions.some((s) => isWorking(s.status) && now - Date.parse(s.createdAt) <= STUCK_AFTER_MS)
  const shown = compact ? submissions.slice(0, 3) : submissions

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!url.trim()) return
    setNotice(null)
    start(async () => {
      const res = await submitEmployer({ url, companyName: name || undefined }).catch(() => ({ ok: false, message: 'We could not save that. Try again in a moment.' }))
      setNotice({ ok: res.ok, text: res.message })
      if (res.ok) {
        setUrl('')
        setName('')
      }
    })
  }

  return (
    <div className="text-left">
      {checking && <RefreshPoller everyMs={5000} maxTimes={120} />}
      <p className="text-sm text-gray-600">
        Can&apos;t find the company you want to work for? Paste the link to its careers page. We&apos;ll check it and start tracking its jobs.
      </p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={urlId}>Careers page or website</Label>
          <Input
            id={urlId}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="acme.com/careers"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={2048}
            disabled={pending || left === 0}
            className="h-10 bg-white"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={nameId}>
            Company name <span className="font-normal text-gray-400">(optional)</span>
          </Label>
          <Input id={nameId} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme" maxLength={80} autoComplete="off" disabled={pending || left === 0} className="h-10 bg-white" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || !url.trim() || left === 0} className="h-10 rounded-full px-5 font-semibold">
            {pending ? 'Adding…' : 'Add employer'}
          </Button>
          <span className="text-xs text-gray-500">{left === 0 ? `You’ve used today’s ${SUBMISSIONS_PER_DAY}. Try again tomorrow.` : `${left} left today`}</span>
        </div>
        {notice && (
          <p role="status" className={cn('fade-up rounded-lg px-3 py-2 text-sm', notice.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-700')}>
            {notice.text}
          </p>
        )}
      </form>

      {shown.length > 0 && (
        <ul className="mt-5 divide-y divide-gray-100 border-t border-gray-100">
          {shown.map((s) => {
            const { text, tone } = describeSubmission(s, now)
            return (
              <li key={s.id} className="flex items-start gap-3 py-3">
                <StatusIcon tone={tone} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-gray-900">{submissionLabel(s)}</p>
                  <p className={cn('text-sm', TONE_TEXT[tone])}>{text}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
