import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { MatchProgressDemo } from './demo'

export const metadata: Metadata = { title: 'Matching screen demo', robots: { index: false } }

/** A look at the "finding your matches" screen without running a match. Development only. */
export default function MatchProgressDemoPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  return <MatchProgressDemo />
}
