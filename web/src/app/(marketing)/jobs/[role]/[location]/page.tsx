import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { LocationPage } from '@/components/marketing/location-page'
import { getLocationPageData, locationDescription, locationMetadata } from '@/lib/locations/page-data'

// Live numbers refresh every six hours. A role/place pair with too few open roles is a 404 until it has enough.
export const revalidate = 21600
export const dynamicParams = true

// Nothing is prerendered at build: hundreds of pages each querying a small database made the build flaky, and a
// build must never fail because of live data. Pages render on first visit, then are cached and refreshed (ISR).
export function generateStaticParams() {
  return []
}

type Params = Promise<{ role: string; location: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { role, location } = await params
  const data = await getLocationPageData(role, location)
  return data ? locationMetadata(data) : {}
}

export default async function RoleInLocationPage({ params }: { params: Params }) {
  const { role, location } = await params
  const data = await getLocationPageData(role, location)
  if (!data) notFound()
  return <LocationPage data={data} description={locationDescription(data)} />
}
