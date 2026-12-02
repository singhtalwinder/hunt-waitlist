import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { TrackOnce } from '@/components/app/track-once'
import { BrandMark } from '@/components/wordmark'
import { getUser } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { AppNav } from './nav'

export const metadata: Metadata = { title: 'Hunt', robots: { index: false } }

/** Only the Admin link needs the user's role, so it streams in on its own instead of holding up the whole page. */
async function AdminLink() {
  const user = await getUser()
  if (!user) return null
  const { data: profile } = await createServiceClient().from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profile?.role !== 'admin') return null
  return (
    <Link href="/admin" className="hover:text-gray-900">
      Admin
    </Link>
  )
}

/**
 * Deliberately does no awaiting of its own: a layout that awaits blocks every page beneath it, and
 * would keep loading.tsx from showing. Each page checks auth itself (requireUser) and the proxy
 * redirects signed-out visitors before anything renders.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <header style={{ viewTransitionName: 'site-header' }} className="sticky top-0 z-20 border-b border-gray-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
          {/* Straight to matches: /app only redirects there, and the page sends unfinished users to onboarding. */}
          <Link href="/app/matches" className="inline-flex" aria-label="hunt.">
            <BrandMark iconSize={26} wordmarkClassName="text-xl" />
          </Link>
          <AppNav className="order-3 w-full sm:order-none sm:w-auto" />
          <div className="ml-auto flex items-center gap-4 text-sm text-gray-500">
            <Suspense fallback={null}>
              <AdminLink />
            </Suspense>
            <form action="/auth/signout" method="post">
              <button className="hover:text-gray-900">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <TrackOnce name="session_started" onceKey="hunt.session" />
      {children}
    </div>
  )
}
