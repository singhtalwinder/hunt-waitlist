import Link from 'next/link'
import { BrandMark } from '@/components/wordmark'

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen flex">
      {/* Left Panel - Forms */}
      <div className="flex-1 flex flex-col justify-center px-4 py-12 sm:px-6 lg:px-20 xl:px-24">
        <div className="mx-auto w-full max-w-sm">
          <Link href="/" className="mb-8 inline-flex" aria-label="hunt.">
            <BrandMark wordmarkClassName="text-2xl" priority />
          </Link>
          
          {children}
        </div>
      </div>

      {/* Right Panel - Art (hidden on mobile) */}
      <div className="hidden lg:flex lg:flex-1 bg-muted relative overflow-hidden">
        <div className="absolute inset-0">
          <img
            src="/auth-illustration-happy.png"
            alt="Hunt - Find your next job"
            className="w-full h-full object-cover"
          />
          {/* Overlay to ensure text readability if we add any, or just to tint it slightly */}
          <div className="absolute inset-0 bg-orange-50/10" />
        </div>
      </div>
    </div>
  )
}
