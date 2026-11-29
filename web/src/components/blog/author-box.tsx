import Link from 'next/link'
import { AUTHOR, authorPath } from '@/lib/blog/author'

export function AuthorBox() {
  return (
    <section aria-label="About the author" className="mt-10 flex gap-4 rounded-2xl border border-gray-200 p-5">
      <div
        aria-hidden="true"
        className="font-hunt flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-bold text-white"
      >
        {AUTHOR.name
          .split(' ')
          .map((w) => w[0])
          .join('')}
      </div>
      <div>
        <p className="font-semibold text-gray-900">
          <Link href={authorPath} rel="author" className="hover:text-primary">
            {AUTHOR.name}
          </Link>
          <span className="font-normal text-gray-500"> · {AUTHOR.role}</span>
        </p>
        <p className="mt-1 text-sm leading-6 text-gray-600">{AUTHOR.bio}</p>
        <a
          href={AUTHOR.xUrl}
          target="_blank"
          rel="noopener noreferrer me"
          className="mt-2 inline-block text-sm font-medium text-primary hover:underline"
        >
          Follow {AUTHOR.handle} on X
        </a>
      </div>
    </section>
  )
}
