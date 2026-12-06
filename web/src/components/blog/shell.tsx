import Link from 'next/link'
import { LogoDevCredit } from '@/components/logo-dev-credit'
import { BrandMark } from '@/components/wordmark'
import { ctaHref } from '@/lib/blog/seo'

export function BlogHeader() {
  return (
    <header style={{ viewTransitionName: 'site-header' }} className="sticky top-0 z-50 w-full border-b border-gray-100 bg-white/90 px-6 py-4 backdrop-blur md:px-12 lg:px-20">
      <nav aria-label="Main" className="mx-auto flex max-w-7xl items-center justify-between">
        <Link href="/" className="flex shrink-0 items-center" aria-label="hunt.">
          <BrandMark wordmarkClassName="text-2xl text-black" priority />
        </Link>
        <div className="flex items-center gap-5">
          <Link href="/jobs" className="hidden text-sm font-medium text-gray-600 transition-colors hover:text-black sm:inline">
            Jobs by role
          </Link>
          <Link href="/insights" className="hidden text-sm font-medium text-gray-600 transition-colors hover:text-black sm:inline">
            Insights
          </Link>
          <Link href="/blog" className="text-sm font-medium text-gray-600 transition-colors hover:text-black">
            Blog
          </Link>
          <Link
            href={ctaHref('header', 'nav')}
            className="rounded-full bg-black px-5 py-2.5 text-sm font-medium text-white shadow-lg shadow-black/10 transition-colors hover:bg-gray-800"
          >
            Find my matches
          </Link>
        </div>
      </nav>
    </header>
  )
}

export function BlogFooter() {
  return (
    <footer className="border-t border-gray-200 bg-white py-12">
      <div className="mx-auto max-w-7xl px-6 md:px-12 lg:px-20">
        <div className="flex flex-col items-center justify-between gap-6 md:flex-row">
          <Link href="/" className="flex items-center" aria-label="hunt.">
            <BrandMark iconSize={24} wordmarkClassName="text-lg text-black" />
          </Link>
          <div className="flex items-center gap-6 text-sm text-gray-600">
            <Link href="/jobs" className="transition-colors hover:text-primary">
              Jobs by role
            </Link>
            <Link href="/insights" className="transition-colors hover:text-primary">
              Insights
            </Link>
            <Link href="/blog" className="transition-colors hover:text-primary">
              Blog
            </Link>
            <Link href="/privacy" className="transition-colors hover:text-primary">
              Privacy Policy
            </Link>
            <Link href="/terms" className="transition-colors hover:text-primary">
              Terms of Service
            </Link>
          </div>
          <p className="text-sm text-gray-500">
            © {new Date().getFullYear()} Hunt. All rights reserved. <LogoDevCredit />
          </p>
        </div>
      </div>
    </footer>
  )
}
