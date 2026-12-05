import Link from 'next/link'
import { AddEmployer } from '@/components/app/add-employer'
import { DeleteAccount, EmailToggle } from '@/components/app/settings-controls'
import { GoogleTagPurchase } from '@/components/google-tag-events'
import { PageExit } from '@/components/motion/page-transition'
import { Button } from '@/components/ui/button'
import { requireUser } from '@/lib/auth'
import { billingReady, FREE_MATCH_LIMIT, hasFullAccess, loadCheckoutPurchase } from '@/lib/billing/stripe'
import { requireOnboardedCandidate } from '@/lib/candidate/server'
import { loadSubmissions } from '@/lib/candidate/submissions-server'
import { billingEnabled } from '@/lib/env'
import { createServiceClient } from '@/lib/supabase/service'

const BILLING_NOTICE: Record<string, string> = {
  success: "You're upgraded. Thanks for supporting Hunt!",
  cancelled: 'Checkout cancelled. Nothing was charged.',
  unavailable: "Upgrades aren't available yet.",
}

function Card({ title, i, id, children }: { title: string; i: number; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} style={{ '--i': i } as React.CSSProperties} className="fade-up rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
      <h2 className="mb-4 font-hunt text-lg font-bold text-black">{title}</h2>
      {children}
    </section>
  )
}

export default async function SettingsPage({ searchParams }: PageProps<'/app/settings'>) {
  const params = await searchParams
  const billing = params.billing
  const sessionId = (params as { session_id?: string }).session_id
  const user = await requireUser('/app/settings')
  const db = createServiceClient()
  const [candidate, { data: sub }, full, employers, purchase] = await Promise.all([
    requireOnboardedCandidate(user),
    db.from('subscriptions').select('status, current_period_end, stripe_customer_id').eq('user_id', user.id).maybeSingle(),
    hasFullAccess(db, user.id),
    loadSubmissions(user.id),
    sessionId ? loadCheckoutPurchase(user.id, sessionId) : null,
  ])
  const notice = typeof billing === 'string' ? BILLING_NOTICE[billing] : undefined

  return (
    <PageExit>
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="fade-up font-hunt text-2xl font-bold text-black sm:text-3xl">Settings</h1>
      {notice && <p className="fade-up rounded-xl bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
      {purchase && <GoogleTagPurchase purchase={{ ...purchase, email: user.email }} />}

      <Card title="Email" i={1}>
        <div className="flex items-start justify-between gap-4 sm:gap-6">
          <div>
            <p className="font-medium text-gray-900">Weekly matches</p>
            <p className="mt-1 text-sm text-gray-500">Every Monday: the new roles we think you&apos;d genuinely get. If nothing fits, we say so.</p>
          </div>
          <EmailToggle frequency={candidate.email_frequency === 'off' ? 'off' : 'weekly'} />
        </div>
      </Card>

      <Card title="Add an employer" i={2} id="add-employer">
        <AddEmployer submissions={employers.submissions} left={employers.left} now={employers.now} />
      </Card>

      <Card title="Plan" i={2}>
        {!billingEnabled() ? (
          <p className="text-sm text-gray-600">Hunt is free while we&apos;re in early access. Every feature is included.</p>
        ) : full ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900">Hunt Pro</p>
              <p className="mt-1 text-sm text-gray-500">
                {sub?.status === 'past_due' ? 'Your last payment failed. Update your card to keep Pro.' : 'All matches, every week.'}
                {sub?.current_period_end && ` Renews ${new Date(sub.current_period_end).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.`}
              </p>
            </div>
            {sub?.stripe_customer_id && (
              <form action="/api/stripe/portal" method="post">
                <Button variant="outline">Manage billing</Button>
              </form>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-medium text-gray-900">Free</p>
              <p className="mt-1 text-sm text-gray-500">Your top {FREE_MATCH_LIMIT} matches each week. Upgrade to see every match with full explanations.</p>
            </div>
            {billingReady() && (
              <form action="/api/stripe/checkout" method="post">
                <Button className="rounded-full">Upgrade</Button>
              </form>
            )}
          </div>
        )}
      </Card>

      <Card title="Account" i={3}>
        <p className="text-sm text-gray-600">
          Signed in as <span className="font-medium text-gray-900">{user.email}</span>.{' '}
          <Link href="/forgot-password" className="text-primary hover:underline">
            Change password
          </Link>
        </p>
        <div className="mt-5">
          <DeleteAccount />
        </div>
      </Card>
    </div>
    </PageExit>
  )
}
