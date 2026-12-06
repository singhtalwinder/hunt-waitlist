import { getAllPosts } from '@/lib/blog/posts'
import { postUrl } from '@/lib/blog/seo'
import { siteUrl } from '@/lib/env'
import { listPublishedSummaries } from '@/lib/insights/public'
import { insightUrl } from '@/lib/insights/seo'
import { ROLE_GUIDES } from '@/lib/roles/content'

/** https://llmstxt.org: a plain-text map of the site for AI assistants and answer engines. */
// Blog posts are built at deploy time; the insight reports are read hourly.
export const revalidate = 3600

export async function GET() {
  const posts = getAllPosts()
  const insights = await listPublishedSummaries(30).catch(() => [])
  const body = `# Hunt

> Hunt (${siteUrl()}) matches tech job seekers to the jobs they actually fit. It reads your resume, monitors company career pages and applicant tracking systems directly (so many jobs appear before, or without, a LinkedIn listing), and aims to alert you as soon as a new job that matches you is listed. Hunt is free to try.

## What Hunt does

- Matches candidates to jobs on real fit (domain, seniority, industry context, skills) rather than keyword overlap.
- Pulls jobs straight from company career pages and ATS platforms such as Greenhouse, Lever, Ashby, Workable, SmartRecruiters and Workday.
- Explains each match and hides jobs that are not a fit, so candidates apply to fewer, better-matched roles.

## Blog: how hiring works and how to get hired

${posts.map((p) => `- [${p.title}](${postUrl(p.slug)}): ${p.tldr}`).join('\n')}

## Hiring insights: what Hunt sees in US hiring

Data reports counted from company career pages (US roles, by employer posting date), with the method at ${siteUrl()}/insights/methodology.

${insights.length ? insights.map((r) => `- [${r.title}](${insightUrl(r.kind, r.key)}): ${r.tldr}`).join('\n') : `- [Hiring insights](${siteUrl()}/insights)`}

## Jobs by role

${ROLE_GUIDES.map((g) => `- [${g.seoTitle}](${siteUrl()}/jobs/${g.slug}): ${g.description}`).join('\n')}

## Author

The blog is written by Talwinder Singh, founder of Hunt (https://x.com/talwinderbuilds).

## Links

- [Jobs by role](${siteUrl()}/jobs)
- [Blog index](${siteUrl()}/blog)
- [Hiring insights](${siteUrl()}/insights)
- [Sign up](${siteUrl()}/signup)
- [RSS feed](${siteUrl()}/blog/feed.xml)
`
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}
