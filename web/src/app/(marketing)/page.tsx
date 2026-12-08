import { LiveProof } from '@/components/marketing/live-proof'
import { RoleFamilies } from '@/components/marketing/role-families'
import { getLiveOverview } from '@/lib/live/overview'
import { HomeClient } from './home-client'

// The live demo (counts, newest role, companies) refreshes every 15 minutes.
export const revalidate = 900

export default async function Home() {
  const overview = await getLiveOverview()
  // After a new deploy there is no last-good ISR page, so throwing here 500s the homepage. Render
  // without live numbers instead; the next successful revalidation fills them in.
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
          ? { totalRoles: overview.totalRoles, addedToday: overview.addedToday, updatedAt: overview.updatedAt }
          : undefined
      }
      heroLogos={overview?.logos.map((c) => ({ name: c.name, logo: c.logo }))}
    />
  )
}
