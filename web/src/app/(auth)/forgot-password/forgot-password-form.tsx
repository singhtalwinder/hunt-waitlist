'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckEmail } from '@/components/auth/check-email'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function ForgotPasswordForm() {
  const router = useRouter()
  const [step, setStep] = useState<'email' | 'code' | 'reset'>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const send = () => createClient().auth.resetPasswordForEmail(email)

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
    setStep('code')
    setIsLoading(false)
  }

  const handleVerifyOtp = async (otp: string) => {
    setIsLoading(true)
    setError(null)
    const { error } = await createClient().auth.verifyOtp({ email, token: otp, type: 'recovery' })
    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }
    setStep('reset')
    setIsLoading(false)
  }

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    setError(null)
    if (password !== confirm) {
      setError('Passwords do not match')
      setIsLoading(false)
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      setIsLoading(false)
      return
    }
    const { error } = await createClient().auth.updateUser({ password })
    if (error) {
      setError(error.message)
      setIsLoading(false)
      return
    }
    router.push('/app')
    router.refresh()
  }

  if (step === 'reset') {
    return (
      <form onSubmit={handleReset} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="password">New password</Label>
          <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={isLoading} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">Confirm password</Label>
          <Input id="confirm" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required disabled={isLoading} />
        </div>
        {error && <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>}
        <Button type="submit" className="w-full" disabled={isLoading}>
          {isLoading ? 'Saving...' : 'Update password'}
        </Button>
      </form>
    )
  }

  if (step === 'code') {
    return (
      <CheckEmail
        email={email}
        onVerifyCode={handleVerifyOtp}
        onResend={async () => {
          setIsLoading(true)
          setError(null)
          const { error } = await send()
          if (error) setError(error.message)
          setIsLoading(false)
        }}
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
        {isLoading ? 'Sending...' : 'Send reset code'}
      </Button>
    </form>
  )
}
