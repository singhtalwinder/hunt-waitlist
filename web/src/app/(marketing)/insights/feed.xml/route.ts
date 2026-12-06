import { siteUrl } from '@/lib/env'
import { listPublishedSummaries } from '@/lib/insights/public'
import { insightUrl, INSIGHTS_NAME, INSIGHTS_TAGLINE } from '@/lib/insights/seo'

export const revalidate = 3600

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

export async function GET() {
  const reports = await listPublishedSummaries(50).catch(() => [])
  const items = reports
    .map(
      (r) => `    <item>
      <title>${esc(r.title)}</title>
      <link>${insightUrl(r.kind, r.key)}</link>
      <guid isPermaLink="true">${insightUrl(r.kind, r.key)}</guid>
      <pubDate>${new Date(r.publishedAt || Date.now()).toUTCString()}</pubDate>
      <category>${esc(r.kind)}</category>
      <description>${esc(r.tldr)}</description>
    </item>`,
    )
    .join('\n')
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(INSIGHTS_NAME)}</title>
    <link>${siteUrl()}/insights</link>
    <description>${esc(INSIGHTS_TAGLINE)}</description>
    <language>en</language>
    <atom:link href="${siteUrl()}/insights/feed.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`
  return new Response(xml, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } })
}
