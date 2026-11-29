'use client'

import { FileText, Shield, Upload, X } from 'lucide-react'
import { useRef, useState, useTransition } from 'react'
import { skipResume, submitResume } from '@/app/app/actions'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'

const MAX_BYTES = 5 * 1024 * 1024

export function ResumeUpload({ userId, compact = false }: { userId: string; compact?: boolean }) {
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
      if (!res.ok) setError(res.message)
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
          {pending ? 'Uploading and reading…' : 'Continue'}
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
          <button
            type="button"
            disabled={pending}
            onClick={() => start(async () => void (await skipResume()))}
            className="mt-5 w-full text-center text-sm text-gray-500 hover:text-gray-900"
          >
            No resume handy? Fill in your profile yourself →
          </button>
        </>
      )}
    </div>
  )
}
