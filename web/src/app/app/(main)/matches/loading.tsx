import { MatchesSkeleton } from '@/components/app/matches-skeleton'
import { PageExit } from '@/components/motion/page-transition'

export default function MatchesLoading() {
  return (
    <PageExit>
      <MatchesSkeleton />
    </PageExit>
  )
}
