import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { requireUser } from '@/lib/auth'
import { createServiceClient } from '@/lib/supabase/service'
import { AppNav } from './nav'

export const metadata: Metadata = { title: 'Hunt', robots: { index: false } }

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser()
  const { data: profile } = await createServiceClient().from('profiles').select('role').eq('id', user.id).maybeSingle()
  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <header className="sticky top-0 z-20 border-b border-gray-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-5">
          <Link href="/app" className="flex items-center gap-2">
            <Image src="/paper.png" alt="" width={26} height={26} />
            <span className="font-hunt text-xl font-bold">Hunt</span>
          </Link>
          <AppNav className="order-3 w-full sm:order-none sm:w-auto" />
          <div className="ml-auto flex items-center gap-4 text-sm text-gray-500">
            {profile?.role === 'admin' && (
              <Link href="/admin" className="hover:text-gray-900">
                Admin
              </Link>
            )}
            <form action="/auth/signout" method="post">
              <button className="hover:text-gray-900">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      {children}
    </div>
  )
}
