import { LiveProof } from '@/components/marketing/live-proof'
import { RoleFamilies } from '@/components/marketing/role-families'
import { getLiveOverview } from '@/lib/live/overview'
import { HomeClient } from './home-client'

// The live demo (counts, newest role, companies) refreshes every 15 minutes.
export const revalidate = 900

export default async function Home() {
  const overview = await getLiveOverview()
  // If the database is slow or down, do not cache a page with the live sections stripped out for 15 minutes.
  // Throwing during a background revalidation keeps the last good page being served and retries on the next
  // request. The production build is exempt so a database blip can never fail a deploy.
  if (!overview && process.env.NEXT_PHASE !== 'phase-production-build') {
    throw new Error('Live overview unavailable, keeping the last good homepage')
  }
  return (
    <HomeClient
      liveProof={
        <>
          {overview ? <LiveProof overview={overview} /> : null}
          <RoleFamilies />
        </>
      }
      liveStats={
        overview
          ? { totalRoles: overview.totalRoles, postedToday: overview.postedToday, updatedAt: overview.updatedAt }
          : undefined
      }
      heroLogos={overview?.logos.map((c) => ({ name: c.name, logo: c.logo }))}
    />
  )
}
