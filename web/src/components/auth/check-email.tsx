'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function CheckEmail({
  email,
  onVerifyCode,
  onResend,
  isLoading,
  error,
  action = 'a confirmation link',
}: {
  email: string
  onVerifyCode: (code: string) => Promise<void>
  onResend: () => Promise<void>
  isLoading: boolean
  error: string | null
  action?: string
}) {
  const [otp, setOtp] = useState('')
  const [showCode, setShowCode] = useState(false)

  return (
    <div>
      <div className="mb-6 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-orange-100">
          <svg className="h-8 w-8 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
            />
          </svg>
        </div>
        <h2 className="mb-2 text-xl font-semibold">Check your email</h2>
        <p className="text-sm text-muted-foreground">
          We sent {action} to <strong>{email}</strong>. Open it to continue.
        </p>
      </div>

      {error && <div className="mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}

      <div className="space-y-3 text-center">
        <button type="button" onClick={() => void onResend()} disabled={isLoading} className="text-sm text-muted-foreground hover:text-primary">
          Didn&apos;t get it? Resend email
        </button>
        <div>
          <button type="button" onClick={() => setShowCode((v) => !v)} className="text-sm text-muted-foreground hover:text-primary">
            {showCode ? 'Hide code' : 'I have a code instead'}
          </button>
        </div>
      </div>

      {showCode && (
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void onVerifyCode(otp)
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="otp">Verification code</Label>
            <Input
              id="otp"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={8}
              placeholder="6-digit code"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
              required
              disabled={isLoading}
              className="text-center text-2xl tracking-widest"
            />
          </div>
          <Button type="submit" className="w-full" disabled={isLoading || otp.length < 6}>
            {isLoading ? 'Verifying...' : 'Verify'}
          </Button>
        </form>
      )}
    </div>
  )
}
