'use client'

import { useEffect, useState } from 'react'
import { MatchProgressView } from '@/components/app/match-progress'
import type { MatchStage } from '@/lib/match/progress'

/**
 * When the matcher's stage changes, as the page would see it on a poll. Deliberately uneven, like the real thing: the
 * first stages finish together between two polls, rank takes a while, and writing is the long tail.
 */
const FEED: Array<[ms: number, stage: MatchStage | null]> = [
  [0, null],
  [3000, 'rules'],
  [10_000, 'rank'],
  [22_000, 'write'],
  [40_000, 'done'],
]

function Run() {
  const [stage, setStage] = useState<MatchStage | null>(null)
  useEffect(() => {
    const timers = FEED.map(([ms, s]) => setTimeout(() => setStage(s), ms))
    return () => timers.forEach(clearTimeout)
  }, [])
  return (
    <>
      <span className="fixed bottom-3 left-3 rounded-full bg-white px-3 py-1 text-xs text-gray-500 shadow">{stage === 'done' ? 'Done: the matches list replaces this' : stage ? `Matcher is on: ${stage}` : 'Queued, no progress yet'}</span>
      {stage !== 'done' && <MatchProgressView progress={stage ? { stage } : null} poll={false} />}
    </>
  )
}

export function MatchProgressDemo() {
  const [run, setRun] = useState(0)
  return (
    <div className="min-h-screen bg-[#faf9f7]">
      <div className="mx-auto flex max-w-7xl items-center gap-3 border-b border-gray-200/70 bg-white px-4 py-3 text-sm text-gray-500">
        <span className="font-semibold text-gray-900">Demo</span>
        <button type="button" onClick={() => setRun((r) => r + 1)} className="ml-auto rounded-full border border-gray-300 px-3 py-1 text-gray-700 hover:bg-gray-50">
          Restart
        </button>
      </div>
      <div className="mx-auto max-w-7xl px-4 sm:px-5">
        <Run key={run} />
      </div>
    </div>
  )
}
