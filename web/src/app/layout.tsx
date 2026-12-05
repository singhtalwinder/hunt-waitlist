import type { Metadata } from 'next'
import { Inter, Plus_Jakarta_Sans } from 'next/font/google'
import { GoogleTag, GoogleTagHead } from '@/components/google-tag'
import { PostHogIdentify } from '@/components/posthog-identify'
import './globals.css'

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
})

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: '--font-plus-jakarta',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  metadataBase: new URL('https://hunt.careers'),
  title: "Hunt - Apply where you'll actually get hired.",
  description:
    'Smarter job matching, free to start. We crawl real company career pages to surface active tech roles. No reposted junk, no expired listings.',
  keywords: ['job search', 'tech jobs', 'software engineering', 'product management', 'job matching', 'career'],
  icons: {
    icon: '/paper.png',
    shortcut: '/paper.png',
    apple: '/paper.png',
  },
  openGraph: {
    title: 'Hunt - Stop applying blind.',
    description: "Find tech jobs you're actually likely to get. Smarter job matching, free to start.",
    url: 'https://hunt.careers',
    siteName: 'Hunt',
    type: 'website',
    images: [
      {
        url: '/og-image.png?v=2',
        width: 1220,
        height: 695,
        alt: "Hunt - Stop applying blind. Find tech jobs you're actually likely to get.",
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Hunt - Stop applying blind.',
    description: "Find tech jobs you're actually likely to get. Smarter job matching, free to start.",
    images: ['/og-image.png?v=2'],
  },
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <head>
        <GoogleTagHead />
      </head>
      <body className={`${inter.variable} ${plusJakartaSans.variable} antialiased`}>
        <GoogleTag />
        <PostHogIdentify />
        {children}
      </body>
    </html>
  )
}
