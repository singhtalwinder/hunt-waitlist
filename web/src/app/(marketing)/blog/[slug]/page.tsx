import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { InlineCta } from '@/components/blog/cta'
import { Prose } from '@/components/blog/prose'
import { ROLE_GUIDES } from '@/lib/roles/content'
import { AuthorBox } from '@/components/blog/author-box'
import { AUTHOR, authorPath } from '@/lib/blog/author'
import { getAllPosts, getPost, getRelatedPosts } from '@/lib/blog/posts'
import { ctaHref, formatDate, ogImagePath, postJsonLd, postPath, serializeJsonLd } from '@/lib/blog/seo'

export const dynamicParams = false

export function generateStaticParams() {
  return getAllPosts().map((p) => ({ slug: p.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const post = getPost(slug)
  if (!post) return {}
  const title = `${post.seoTitle} | Hunt`
  return {
    title,
    description: post.description,
    keywords: post.keywords.length ? post.keywords : post.tags,
    authors: [{ name: AUTHOR.name, url: authorPath }],
    creator: AUTHOR.name,
    alternates: { canonical: postPath(post.slug) },
    openGraph: {
      title: post.title,
      description: post.description,
      url: postPath(post.slug),
      siteName: 'Hunt',
      type: 'article',
      publishedTime: post.date,
      modifiedTime: post.updated,
      section: post.category,
      tags: post.tags,
      images: [{ url: ogImagePath(post.slug), width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: 'summary_large_image',
      creator: AUTHOR.handle,
      title: post.title,
      description: post.description,
      images: [ogImagePath(post.slug)],
    },
  }
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = getPost(slug)
  if (!post) notFound()

  const related = getRelatedPosts(post)
  const showUpdated = post.updated !== post.date

  return (
    <main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(postJsonLd(post)) }} />

      <div className="mx-auto max-w-6xl px-6 pb-20 pt-10 md:px-12 md:pt-14">
        <nav aria-label="Breadcrumb" className="mb-8 text-sm text-gray-500">
          <ol className="flex flex-wrap items-center gap-2">
            <li>
              <Link href="/" className="hover:text-primary">
                hunt<span className="text-primary">.</span>
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/blog" className="hover:text-primary">
                Blog
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-gray-700" aria-current="page">
              {post.category}
            </li>
          </ol>
        </nav>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-12 lg:grid-cols-[minmax(0,44rem)_minmax(0,1fr)] lg:gap-16">
          <article>
            <header className="mb-8">
              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-primary">{post.category}</p>
              <h1
                className="font-hunt mb-5 text-4xl font-bold leading-[1.15] text-black md:text-5xl"
              >
                {post.title}
              </h1>
              <p className="text-sm text-gray-500">
                By{' '}
                <Link href={authorPath} rel="author" className="font-medium text-gray-700 hover:text-primary">
                  {AUTHOR.name}
                </Link>{' '}
                ·{' '}
                <time dateTime={post.date}>
                  {formatDate(post.date)}
                </time>
                {showUpdated && (
                  <>
                    {' '}
                    · Updated{' '}
                    <time dateTime={post.updated}>
                      {formatDate(post.updated)}
                    </time>
                  </>
                )}{' '}
                · {post.readingMinutes} min read
              </p>
            </header>

            <section
              aria-label="Short answer"
              className="mb-10 rounded-2xl border border-gray-200 bg-gray-50 px-6 py-5"
            >
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-gray-500">The short answer</p>
              <p className="text-lg font-medium leading-8 text-gray-900">{post.tldr}</p>
            </section>

            <div>
              <Prose blocks={post.blocks} slug={post.slug} ctaHeading={post.ctaHeading} ctaText={post.ctaText} />
            </div>

            <InlineCta slug={post.slug} heading={post.ctaHeading} text={post.ctaText} placement="end" />
            <AuthorBox />
          </article>

          <aside className="hidden lg:block">
            <div className="sticky top-24 space-y-6">
              {post.toc.length > 1 && (
                <nav aria-label="Table of contents" className="rounded-2xl border border-gray-200 p-5">
                  <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">In this article</p>
                  <ol className="space-y-2.5 text-sm leading-snug">
                    {post.toc.map((item) => (
                      <li key={item.id}>
                        <a href={`#${item.id}`} className="text-gray-600 transition-colors hover:text-primary">
                          {item.text}
                        </a>
                      </li>
                    ))}
                  </ol>
                </nav>
              )}
              <div className="rounded-2xl bg-black p-5 text-white">
                <p className="font-hunt mb-2 text-lg font-bold leading-snug">Apply where you fit</p>
                <p className="mb-4 text-sm leading-6 text-gray-300">
                  Hunt matches your resume to jobs straight from company career pages.
                </p>
                <Link
                  href={ctaHref(post.slug, 'sidebar')}
                  className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-orange-600"
                >
                  Find my matches <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </aside>
        </div>

        {related.length > 0 && (
          <section aria-labelledby="related-heading" className="mt-16 border-t border-gray-200 pt-12">
            <h2 id="related-heading" className="font-hunt mb-6 text-2xl font-bold text-black">
              Keep reading
            </h2>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {related.map((p) => (
                <Link
                  key={p.slug}
                  href={postPath(p.slug)}
                  className="group rounded-2xl border border-gray-200 p-5 transition-all hover:border-primary hover:shadow-lg hover:shadow-orange-100"
                >
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-primary">{p.category}</p>
                  <p className="font-hunt mb-2 text-lg font-bold leading-snug text-black">{p.title}</p>
                  <p className="text-sm leading-6 text-gray-600">{p.description}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="roles-heading" className="mt-12 border-t border-gray-200 pt-10">
          <h2 id="roles-heading" className="font-hunt mb-4 text-xl font-bold text-black">
            Find jobs by role
          </h2>
          <ul className="flex flex-wrap gap-2">
            {ROLE_GUIDES.map((g) => (
              <li key={g.slug}>
                <Link
                  href={`/jobs/${g.slug}`}
                  className="inline-block rounded-full border border-gray-200 px-4 py-2 text-sm text-gray-700 transition-colors hover:border-primary hover:text-primary"
                >
                  {g.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  )
}
