import type { Metadata } from 'next'
import Link from 'next/link'
import { AUTHOR, authorJsonLd, authorPath } from '@/lib/blog/author'
import { getAllPosts } from '@/lib/blog/posts'
import { formatDate, postPath, serializeJsonLd } from '@/lib/blog/seo'
import { siteUrl } from '@/lib/env'

const TITLE = `${AUTHOR.name}, founder of Hunt | Hunt Blog`
const DESCRIPTION = `Articles by ${AUTHOR.name} on how hiring really works, what recruiters look for and how to find jobs you actually fit.`

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: authorPath },
  openGraph: { title: TITLE, description: DESCRIPTION, url: authorPath, siteName: 'Hunt', type: 'profile' },
  twitter: { card: 'summary', title: TITLE, description: DESCRIPTION, creator: AUTHOR.handle },
}

export default function AuthorPage() {
  const posts = getAllPosts()
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    url: `${siteUrl()}${authorPath}`,
    mainEntity: authorJsonLd(),
  }

  return (
    <main className="mx-auto max-w-3xl px-6 pb-20 pt-14 md:px-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <h1 className="font-hunt mb-2 text-4xl font-bold text-black">{AUTHOR.name}</h1>
      <p className="mb-4 text-gray-500">{AUTHOR.role}</p>
      <p className="mb-4 text-lg leading-8 text-gray-700">{AUTHOR.bio}</p>
      <a
        href={AUTHOR.xUrl}
        target="_blank"
        rel="noopener noreferrer me"
        className="mb-12 inline-block font-medium text-primary hover:underline"
      >
        Follow {AUTHOR.handle} on X
      </a>

      <h2 className="font-hunt mb-5 text-2xl font-bold text-black">Articles</h2>
      <ul className="divide-y divide-gray-200 border-y border-gray-200">
        {posts.map((p) => (
          <li key={p.slug} className="py-4">
            <Link href={postPath(p.slug)} className="font-semibold text-gray-900 hover:text-primary">
              {p.title}
            </Link>
            <p className="mt-1 text-sm text-gray-500">
              <time dateTime={p.date}>{formatDate(p.date)}</time> · {p.category}
            </p>
          </li>
        ))}
      </ul>
    </main>
  )
}
