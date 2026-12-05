'use client'

import { useState } from 'react'
import posthog from 'posthog-js'
import { CheckEmail } from '@/components/auth/check-email'
import { AuthDivider, GoogleButton } from '@/components/auth/google-button'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Step = 'form' | 'verify'

/** New accounts have no profile yet, so land on onboarding directly. Going via /app/matches flashed its loading screen before bouncing here. */
const AFTER_SIGNUP = '/app/onboarding'

export function SignupForm() {
  const [step, setStep] = useState<Step>('form')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)

    if (password !== confirmPassword) {
      setError('Passwords do not match')
      setIsLoading(false)
      return
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      setIsLoading(false)
      return
    }

    const supabase = createClient()
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${AFTER_SIGNUP}`,
      },
    })

    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }

    posthog.capture('signed_up', { method: 'email' })
    setStep('verify')
    setIsLoading(false)
  }

  const handleVerifyOtp = async (otp: string) => {
    setIsLoading(true)
    setError(null)
    const supabase = createClient()
    const { error } = await supabase.auth.verifyOtp({ email, token: otp, type: 'email' })
    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }
    window.location.href = AFTER_SIGNUP
  }

  const handleResend = async () => {
    setIsLoading(true)
    setError(null)
    const supabase = createClient()
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${AFTER_SIGNUP}` },
    })
    if (error) setError(error.message)
    setIsLoading(false)
  }

  if (step === 'verify') {
    return <CheckEmail email={email} onVerifyCode={handleVerifyOtp} onResend={handleResend} isLoading={isLoading} error={error} />
  }

  return (
    <div>
      <GoogleButton defaultNext={AFTER_SIGNUP} disabled={isLoading} onError={setError} onStart={() => posthog.capture('signed_up', { method: 'google' })} />
      <AuthDivider label="or email" />
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="fullName">Full Name</Label>
          <Input id="fullName" type="text" placeholder="John Doe" value={fullName} onChange={(e) => setFullName(e.target.value)} required disabled={isLoading} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={isLoading} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" placeholder="Create a password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={isLoading} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirmPassword">Confirm Password</Label>
          <Input id="confirmPassword" type="password" placeholder="Confirm your password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required disabled={isLoading} />
        </div>
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? 'Creating account...' : 'Create account'}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          By creating an account, you agree to our{' '}
          <a href="/terms" className="underline hover:text-primary">
            Terms of Service
          </a>{' '}
          and{' '}
          <a href="/privacy" className="underline hover:text-primary">
            Privacy Policy
          </a>
        </p>
      </form>
    </div>
  )
}
