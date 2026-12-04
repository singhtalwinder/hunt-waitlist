'use client'

import { ArrowRight, ExternalLink, FileText, RefreshCw, Shield, Trash2, Upload, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { removeResume, submitResume } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { RESUME_MAX_BYTES } from '@/lib/candidate/resume-file'

/** A resume that is already uploaded and stored, so the page can show it instead of an empty drop zone. */
export interface CurrentResume {
  name: string
  url: string
  sizeBytes: number | null
  uploadedAt: string | null
}

const formatMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MB`

/**
 * Posts the PDF to Hunt, which writes it to Storage. Direct browser uploads to supabase.co fail as
 * "Failed to fetch" on some networks (the phone can load Hunt, but not Frankfurt). `onUploaded` and
 * `onSkip` are plain client callbacks so onboarding moves on immediately — the request keeps running
 * while they answer questions. Without them (the profile page) the page waits, then re-renders. With
 * `current`, the uploaded PDF is shown with options to view, replace or remove it.
 */
export function ResumeUpload({
  compact = false,
  current = null,
  onUploaded,
  onUploadError,
  onSkip,
}: {
  compact?: boolean
  current?: CurrentResume | null
  onUploaded?: () => void
  onUploadError?: (message: string) => void
  onSkip?: () => void
}) {
  const router = useRouter()
  const [file, setFile] = useState<File | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const [handingOff, setHandingOff] = useState(false)
  const [confirmingRemove, setConfirmingRemove] = useState(false)
  const sent = useRef(false)
  const input = useRef<HTMLInputElement>(null)

  const pick = (f: File | undefined) => {
    setError(null)
    sent.current = false
    if (!f) return
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) return setError('Please upload a PDF. Export from Word or Google Docs with “Save as PDF”.')
    if (f.size > RESUME_MAX_BYTES) return setError('That file is over 5 MB. Try exporting a smaller PDF.')
    setConfirmingRemove(false)
    setFile(f)
  }

  const clearFile = () => {
    setFile(null)
    if (input.current) input.current.value = ''
  }

  const upload = () => {
    if (!file || sent.current) return
    const data = new FormData()
    data.append('file', file)
    const fail = (message: string) => {
      sent.current = false
      setHandingOff(false)
      setError(message)
      onUploadError?.(message)
    }
    // Onboarding can move on as soon as the request is in flight: reading the PDF takes longer than
    // the questions, so waiting here only taught people to skip the upload.
    if (onUploaded) {
      sent.current = true
      setHandingOff(true)
      void submitResume(data)
        .then((res) => {
          if (!res.ok) fail(res.message)
        })
        .catch(() => fail('Upload failed. Check your connection and try again.'))
      onUploaded()
      return
    }
    start(async () => {
      try {
        const res = await submitResume(data)
        if (!res.ok) return setError(res.message)
      } catch {
        return setError('Upload failed. Check your connection and try again.')
      }
      clearFile()
      router.refresh()
    })
  }

  const remove = () =>
    start(async () => {
      const res = await removeResume()
      if (!res.ok) return setError(res.message)
      setConfirmingRemove(false)
      router.refresh()
    })

  const showCurrent = !!current && !file
  const uploadedOn = current?.uploadedAt ? new Date(current.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null
  const currentMeta = [uploadedOn && `Uploaded ${uploadedOn}`, current?.sizeBytes != null && formatMb(current.sizeBytes)].filter(Boolean).join(' · ')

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
        className={`rounded-2xl border-2 p-4 transition-[background-color,border-color,transform] duration-300 ease-[var(--ease-out-expo)] sm:p-6 ${
          showCurrent ? 'border-solid text-left' : 'border-dashed text-center'
        } ${
          dragging
            ? 'scale-[1.01] border-primary bg-orange-50'
            : file || showCurrent
              ? 'border-green-300 bg-green-50'
              : 'border-gray-200 bg-white hover:border-gray-300'
        }`}
      >
        <input ref={input} type="file" accept="application/pdf,.pdf" className="hidden" id="resume-file" onChange={(e) => pick(e.target.files?.[0])} />
        {showCurrent ? (
          <div key="current" className="fade-up">
            <div className="flex items-center gap-3">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-green-100">
                <FileText className="size-6 text-green-600" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-gray-900" title={current.name}>{current.name}</p>
                {currentMeta && <p className="text-sm text-gray-500">{currentMeta}</p>}
              </div>
              <a
                href={current.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors duration-200 hover:text-gray-900"
              >
                View <ExternalLink className="size-3.5" />
              </a>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {confirmingRemove ? (
                <>
                  <span className="mr-1 text-sm text-gray-600">Remove this resume? Your profile stays as it is.</span>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={remove}
                    className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-4 py-1.5 text-sm font-semibold text-white transition-[background-color,transform] duration-200 hover:bg-red-700 active:scale-95 disabled:opacity-50"
                  >
                    {pending ? 'Removing…' : 'Yes, remove'}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setConfirmingRemove(false)}
                    className="rounded-full px-3 py-1.5 text-sm text-gray-600 transition-colors duration-200 hover:text-gray-900"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <label
                    htmlFor="resume-file"
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-gray-300 bg-white px-4 py-1.5 text-sm font-semibold text-gray-800 transition-[border-color,transform] duration-200 hover:border-gray-400 active:scale-95"
                  >
                    <RefreshCw className="size-3.5" /> Change
                  </label>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setConfirmingRemove(true)}
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-gray-500 transition-colors duration-200 hover:text-red-600"
                  >
                    <Trash2 className="size-3.5" /> Remove
                  </button>
                </>
              )}
            </div>
          </div>
        ) : file ? (
          <div key="file" className="fade-up flex flex-col items-center">
            <div className="pop-in mb-2 flex size-12 items-center justify-center rounded-full bg-green-100">
              <FileText className="size-6 text-green-600" />
            </div>
            <p className="font-medium text-gray-900">{file.name}</p>
            <p className="mb-2 text-sm text-gray-500">{formatMb(file.size)}</p>
            <button
              type="button"
              disabled={pending}
              onClick={clearFile}
              className="inline-flex items-center gap-1.5 text-sm text-gray-500 transition-colors duration-200 hover:text-red-600"
            >
              <X className="size-4" /> {current ? 'Keep current resume' : 'Remove'}
            </button>
          </div>
        ) : (
          <div key="empty" className="fade-up">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-gray-100">
              <Upload className="size-6 text-gray-400" />
            </div>
            <label
              htmlFor="resume-file"
              className="mb-2 inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary px-6 py-2.5 font-semibold text-white shadow-lg shadow-orange-500/25 transition-[background-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:bg-orange-600 active:scale-95"
            >
              <Upload className="size-4" /> Upload resume
            </label>
            <p className="text-sm text-gray-500">PDF, up to 5 MB · or drop it here</p>
          </div>
        )}
      </div>

      {error && <p className="fade-up mt-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {file && (
        <Button onClick={upload} disabled={pending || handingOff} className="fade-up mt-4 h-11 w-full rounded-full text-base font-semibold transition-transform duration-200 ease-[var(--ease-out-expo)] active:scale-[0.98]">
          {pending || handingOff ? 'Uploading…' : current ? 'Replace resume' : 'Continue'}
        </Button>
      )}

      {!compact && (
        <>
          <p className="mt-3 text-center text-xs text-gray-500">
            <Shield className="mr-1 inline-block size-3.5 align-text-bottom text-gray-400" />
            <span className="font-medium text-gray-700">Your resume stays private.</span> We never share it with employers. It&apos;s only used to find and explain your matches.
          </p>
          {onSkip && (
            <div className="mt-4">
              <div className="mb-3 flex items-center gap-3 text-xs uppercase tracking-wide text-gray-400">
                <span className="h-px flex-1 bg-gray-200" />
                or
                <span className="h-px flex-1 bg-gray-200" />
              </div>
              <button
                type="button"
                disabled={pending || handingOff}
                onClick={onSkip}
                className="group flex w-full items-center justify-between gap-3 rounded-2xl border-2 border-gray-200 bg-gray-50 px-4 py-3 text-left transition-[border-color,background-color,transform] duration-200 ease-[var(--ease-out-expo)] hover:border-gray-300 hover:bg-gray-100 active:scale-[0.99] disabled:opacity-50"
              >
                <span>
                  <span className="block font-semibold text-gray-900">I don&apos;t have a resume</span>
                  <span className="mt-0.5 block text-sm text-gray-500">Add your experience yourself. It takes a few minutes.</span>
                </span>
                <ArrowRight className="size-5 shrink-0 text-gray-400 transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover:translate-x-1" />
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
