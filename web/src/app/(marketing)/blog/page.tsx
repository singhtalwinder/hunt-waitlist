import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { getAllPosts, type Post } from '@/lib/blog/posts'
import { BLOG_NAME, BLOG_TAGLINE, blogIndexJsonLd, ctaHref, formatDate, postPath, serializeJsonLd } from '@/lib/blog/seo'

const TITLE = 'Job search advice from the hiring side | Hunt Blog'
const DESCRIPTION =
  'How hiring really works: ATS myths, what recruiters look for, why applications go unanswered, and how to find jobs you actually fit.'

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: '/blog',
    types: { 'application/rss+xml': [{ url: '/blog/feed.xml', title: BLOG_NAME }] },
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: '/blog',
    siteName: 'Hunt',
    type: 'website',
    images: [{ url: '/og-image.png?v=2', width: 1220, height: 695, alt: BLOG_NAME }],
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: ['/og-image.png?v=2'] },
}

function PostMeta({ post }: { post: Post }) {
  return (
    <p className="text-sm text-gray-500">
      <time dateTime={post.date}>{formatDate(post.date)}</time> · {post.readingMinutes} min read
    </p>
  )
}

export default function BlogIndex() {
  const posts = getAllPosts()
  const featured = posts.find((p) => p.featured) ?? posts[0]
  const rest = posts.filter((p) => p !== featured)

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(blogIndexJsonLd(posts)) }} />

      <section className="bg-gradient-to-b from-orange-50/40 to-white px-6 pb-12 pt-16 md:px-12 md:pt-20">
        <div className="mx-auto max-w-4xl text-center">
          <p className="mb-4 inline-block rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-white">The Hunt Blog</p>
          <h1 className="font-hunt mb-5 text-4xl font-bold leading-tight text-black md:text-5xl">
            How hiring really works, and how to get hired faster
          </h1>
          <p className="mx-auto max-w-2xl text-lg leading-relaxed text-gray-600">{BLOG_TAGLINE}</p>
        </div>
      </section>

      <section className="px-6 pb-20 md:px-12">
        <div className="mx-auto max-w-5xl">
          {featured && (
            <Link
              href={postPath(featured.slug)}
              className="group mb-10 block rounded-2xl border border-gray-200 bg-white p-7 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg hover:shadow-orange-100 md:p-10"
            >
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">{featured.category}</p>
              <h2 className="font-hunt mb-3 text-2xl font-bold leading-tight text-black md:text-4xl">{featured.title}</h2>
              <p className="mb-5 max-w-3xl text-lg leading-relaxed text-gray-600">{featured.description}</p>
              <div className="flex items-center justify-between gap-4">
                <PostMeta post={featured} />
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
                  Read article <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </span>
              </div>
            </Link>
          )}

          <div className="reveal grid grid-cols-1 gap-6 md:grid-cols-2">
            {rest.map((post) => (
              <Link
                key={post.slug}
                href={postPath(post.slug)}
                className="group flex flex-col rounded-2xl border border-gray-200 bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-primary hover:shadow-lg hover:shadow-orange-100"
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">{post.category}</p>
                <h2 className="font-hunt mb-2 text-xl font-bold leading-snug text-black">{post.title}</h2>
                <p className="mb-5 flex-1 leading-relaxed text-gray-600">{post.description}</p>
                <PostMeta post={post} />
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-black px-6 py-16 text-white md:px-12">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="font-hunt mb-4 text-3xl font-bold md:text-4xl">Apply where you actually stand a chance</h2>
          <p className="mb-8 text-lg text-gray-400">
            Hunt reads your resume, watches company career pages directly, and shows you the jobs you genuinely fit, often before
            they reach LinkedIn.
          </p>
          <Link
            href={ctaHref('index', 'footer')}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-8 py-4 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
          >
            Find jobs I actually fit <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>
    </main>
  )
}
