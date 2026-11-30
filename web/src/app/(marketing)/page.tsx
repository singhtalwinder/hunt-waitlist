import { LiveProof } from '@/components/marketing/live-proof'
import { getLiveOverview } from '@/lib/live/overview'
import { HomeClient } from './home-client'

// The live demo (counts, newest role, companies) refreshes every 15 minutes.
export const revalidate = 900

export default async function Home() {
  const overview = await getLiveOverview()
  return (
    <HomeClient
      liveProof={overview ? <LiveProof overview={overview} /> : null}
      liveStats={
        overview
          ? { totalRoles: overview.totalRoles, postedToday: overview.postedToday, newestAt: overview.newestAt }
          : undefined
      }
      heroLogos={overview?.logos.map((c) => ({ name: c.name, logo: c.logo }))}
    />
  )
}
