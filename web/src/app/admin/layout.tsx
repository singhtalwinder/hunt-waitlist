import type { Metadata } from 'next'
import Link from 'next/link'
import { Wordmark } from '@/components/wordmark'
import { requireAdmin } from '@/lib/auth'
import { AdminNav } from './nav'

export const metadata: Metadata = { title: 'Admin · Hunt', robots: { index: false } }

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin()
  return (
    <div className="min-h-screen bg-slate-50">
      <header style={{ viewTransitionName: 'site-header' }} className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-6 py-3">
          <Link href="/admin" className="inline-flex items-center gap-2 text-slate-900">
            <Wordmark className="text-lg" />
            <span className="text-xs font-normal text-slate-400">admin</span>
          </Link>
          <AdminNav />
          <div className="ml-auto flex items-center gap-4 text-sm text-slate-500">
            <Link href="/app/matches" className="hover:text-slate-900">
              App
            </Link>
            <span className="hidden sm:inline">{user.email}</span>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">{children}</main>
    </div>
  )
}
