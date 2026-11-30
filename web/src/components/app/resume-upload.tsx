'use client'

import { ArrowRight, FileText, Shield, Upload, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { submitResume } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

const MAX_BYTES = 5 * 1024 * 1024

/**
 * Uploads the PDF straight to storage, then tells the server to read it in the background. `onUploaded` and
 * `onSkip` are plain client callbacks so onboarding moves on immediately; without them (the profile page)
 * the page just re-renders to show the new state.
 */
export function ResumeUpload({
  userId,
  compact = false,
  onUploaded,
  onSkip,
}: {
  userId: string
  compact?: boolean
  onUploaded?: () => void
  onSkip?: () => void
}) {
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const input = useRef<HTMLInputElement>(null)

  const pick = (f: File | undefined) => {
    setError(null)
    if (!f) return
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) return setError('Please upload a PDF. Export from Word or Google Docs with “Save as PDF”.')
    if (f.size > MAX_BYTES) return setError('That file is over 5 MB. Try exporting a smaller PDF.')
    setFile(f)
  }

  const upload = () =>
    file &&
    start(async () => {
      const path = `${userId}/${Date.now()}.pdf`
      const { error: upError } = await createClient().storage.from('resumes').upload(path, file, { contentType: 'application/pdf' })
      if (upError) return setError(`Upload failed: ${upError.message}`)
      const res = await submitResume(path)
      if (!res.ok) return setError(res.message)
      if (onUploaded) onUploaded()
      else router.refresh()
    })

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          pick(e.dataTransfer.files[0])
        }}
        className={`rounded-2xl border-2 border-dashed p-5 text-center sm:p-8 transition-colors ${
          dragging ? 'border-primary bg-orange-50' : file ? 'border-green-300 bg-green-50' : 'border-gray-200 bg-gray-50 hover:border-gray-300'
        }`}
      >
        <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" id="resume-file" onChange={(e) => pick(e.target.files?.[0])} />
        {file ? (
          <div className="flex flex-col items-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-full bg-green-100">
              <FileText className="size-7 text-green-600" />
            </div>
            <p className="font-medium text-gray-900">{file.name}</p>
            <p className="mb-4 text-sm text-gray-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                setFile(null)
                if (input.current) input.current.value = ''
              }}
              className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-red-600"
            >
              <X className="size-4" /> Remove
            </button>
          </div>
        ) : (
          <>
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-gray-100">
              <Upload className="size-7 text-gray-400" />
            </div>
            <label
              htmlFor="resume-file"
              className="mb-3 inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-6 py-3 font-semibold text-white shadow-lg shadow-orange-500/25 hover:bg-orange-600"
            >
              <Upload className="size-4" /> Upload resume
            </label>
            <p className="text-sm text-gray-500">PDF, up to 5 MB · or drop it here</p>
          </>
        )}
      </div>

      {error && <p className="mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {file && (
        <Button onClick={upload} disabled={pending} className="mt-5 h-12 w-full rounded-full text-base font-semibold">
          {pending ? 'Uploading…' : 'Continue'}
        </Button>
      )}

      {!compact && (
        <>
          <div className="mt-6 flex items-start gap-3 rounded-xl bg-gray-50 p-4">
            <Shield className="mt-0.5 size-5 shrink-0 text-gray-400" />
            <div className="text-sm text-gray-600">
              <p className="mb-1 font-medium text-gray-700">Your resume stays private</p>
              <p>We never share it with employers. It&apos;s only used to find and explain your matches.</p>
            </div>
          </div>
          {onSkip && (
            <div className="mt-6">
              <div className="mb-4 flex items-center gap-3 text-xs uppercase tracking-wide text-gray-400">
                <span className="h-px flex-1 bg-gray-200" />
                or
                <span className="h-px flex-1 bg-gray-200" />
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={onSkip}
                className="flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-gray-200 bg-white p-4 text-left transition-colors hover:border-gray-300 disabled:opacity-50"
              >
                <span>
                  <span className="block font-semibold text-gray-900">I don&apos;t have a resume</span>
                  <span className="mt-0.5 block text-sm text-gray-500">Add your experience yourself. It takes a few minutes.</span>
                </span>
                <ArrowRight className="size-5 shrink-0 text-gray-400" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
