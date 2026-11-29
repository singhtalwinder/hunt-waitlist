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
}: {
  email: string
  onVerifyCode: (code: string) => Promise<void>
  onResend: () => Promise<void>
  isLoading: boolean
  error: string | null
}) {
  const [otp, setOtp] = useState('')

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
          Enter the 6-digit code we sent to <strong>{email}</strong>
        </p>
      </div>

      <form
        className="space-y-4"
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
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={6}
            placeholder="000000"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
            disabled={isLoading}
            className="text-center text-2xl tracking-[0.4em]"
          />
        </div>
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <Button type="submit" className="w-full" disabled={isLoading || otp.length !== 6}>
          {isLoading ? 'Verifying...' : 'Verify'}
        </Button>
        <div className="text-center">
          <button type="button" onClick={() => void onResend()} disabled={isLoading} className="text-sm text-muted-foreground hover:text-primary">
            Didn&apos;t get a code? Resend
          </button>
        </div>
      </form>
    </div>
  )
}
