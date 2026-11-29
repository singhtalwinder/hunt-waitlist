'use client'

import { useState } from 'react'
import { CheckEmail } from '@/components/auth/check-email'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

function resetRedirectTo() {
  return `${window.location.origin}/auth/callback?next=/reset-password`
}

export function ForgotPasswordForm() {
  const [step, setStep] = useState<'email' | 'sent'>('email')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const send = async () => {
    const supabase = createClient()
    return supabase.auth.resetPasswordForEmail(email, { redirectTo: resetRedirectTo() })
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)
    const { error } = await send()
    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }
    setStep('sent')
    setIsLoading(false)
  }

  const handleVerifyOtp = async (otp: string) => {
    setIsLoading(true)
    setError(null)
    const supabase = createClient()
    const { error } = await supabase.auth.verifyOtp({ email, token: otp, type: 'recovery' })
    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }
    window.location.href = '/reset-password'
  }

  const handleResend = async () => {
    setIsLoading(true)
    setError(null)
    const { error } = await send()
    if (error) setError(error.message)
    setIsLoading(false)
  }

  if (step === 'sent') {
    return (
      <CheckEmail
        email={email}
        action="a password reset link"
        onVerifyCode={handleVerifyOtp}
        onResend={handleResend}
        isLoading={isLoading}
        error={error}
      />
    )
  }

  return (
    <form onSubmit={handleSend} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={isLoading} />
      </div>
      {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
      <Button type="submit" className="w-full" disabled={isLoading}>
        {isLoading ? 'Sending...' : 'Send reset link'}
      </Button>
    </form>
  )
}
