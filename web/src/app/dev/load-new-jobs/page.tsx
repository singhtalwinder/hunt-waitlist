'use client'

import { useState } from 'react'
import { LoadNewJobs } from '@/components/app/load-new-jobs'
import { MatchCard, type MatchCardData } from '@/components/app/match-card'

const card = (id: string, title: string, company: string, score: number, verdict: string, isNew = false): MatchCardData => ({
  id, score, verdict, state: 'new', why: '', strengths: [], stretches: [], interviewLikelihood: null, isNew, workplace: 'remote', postedMs: null, salaryValue: null,
  job: { title, company, logoUrl: null, location: null, workplace: 'remote', seniority: null, employmentType: null, salary: null, postedAgo: null, applyUrl: '#', closed: false, description: null, skills: [] },
})

export default function Page() {
  const cards = [card('1', 'Senior Product Designer', 'Linear', 92, 'strong', true), card('2', 'Staff Frontend Engineer', 'Vercel', 88, 'strong'), card('3', 'Product Engineer', 'Supabase', 71, 'stretch')]
  const [x] = useState(0)
  return (
    <div className="mx-auto max-w-sm bg-gray-50 p-6" data-x={x}>
      <div className="mb-2"><LoadNewJobs lastMatchedAt={null} /></div>
      <div className="space-y-2">
        {cards.map((m, i) => <MatchCard key={m.id} match={m} index={i} selected={i === 0} state="new" onSelect={() => {}} />)}
      </div>
    </div>
  )
}
