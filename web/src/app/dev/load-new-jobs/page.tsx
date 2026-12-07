import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { LoadNewJobsDemo } from './demo'

export const metadata: Metadata = { title: 'Load new jobs demo', robots: { index: false } }

/** A look at the "Load new jobs" button and what follows it, without a signed-in user or a real match run. Development only. */
export default function LoadNewJobsDemoPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <LoadNewJobsDemo />
}
