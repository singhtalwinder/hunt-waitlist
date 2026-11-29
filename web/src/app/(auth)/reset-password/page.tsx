import { ResetPasswordForm } from './reset-password-form'

export default function ResetPasswordPage() {
  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-bold tracking-tight">Set a new password</h1>
        <p className="mt-2 text-sm text-muted-foreground">Choose a password for your Hunt account.</p>
      </div>
      <ResetPasswordForm />
    </>
  )
}
