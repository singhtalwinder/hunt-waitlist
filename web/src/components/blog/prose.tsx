import Link from 'next/link'
import { Fragment } from 'react'
import type { Block, Inline } from '@/lib/blog/markdown'
import { InlineCta } from './cta'
import { BlogFigure } from './figure'

function Inlines({ nodes }: { nodes: Inline[] }) {
  return (
    <>
      {nodes.map((n, i) => {
        switch (n.type) {
          case 'text':
            return <Fragment key={i}>{n.text}</Fragment>
          case 'bold':
            return (
              <strong key={i} className="font-semibold text-gray-900">
                <Inlines nodes={n.children} />
              </strong>
            )
          case 'italic':
            return (
              <em key={i}>
                <Inlines nodes={n.children} />
              </em>
            )
          case 'code':
            return (
              <code key={i} className="rounded bg-gray-100 px-1.5 py-0.5 text-[0.9em] text-gray-800">
                {n.text}
              </code>
            )
          case 'link': {
            const className = 'font-medium text-primary underline underline-offset-2 hover:text-orange-700'
            if (n.href.startsWith('/') || n.href.startsWith('#')) {
              return (
                <Link key={i} href={n.href} className={className}>
                  <Inlines nodes={n.children} />
                </Link>
              )
            }
            return (
              <a key={i} href={n.href} target="_blank" rel="noopener noreferrer" className={className}>
                <Inlines nodes={n.children} />
              </a>
            )
          }
        }
      })}
    </>
  )
}

interface ProseProps {
  blocks: Block[]
  slug: string
  ctaHeading: string
  ctaText: string
}

export function Prose({ blocks, slug, ctaHeading, ctaText }: ProseProps) {
  return (
    <div className="text-[1.0625rem] leading-8 text-gray-700">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'heading':
            return b.level === 2 ? (
              <h2
                key={i}
                id={b.id}
                className="font-hunt mt-14 mb-4 scroll-mt-24 text-2xl font-bold leading-tight text-black md:text-3xl"
              >
                <Inlines nodes={b.children} />
              </h2>
            ) : (
              <h3
                key={i}
                id={b.id}
                className="font-hunt mt-9 mb-3 scroll-mt-24 text-xl font-bold leading-snug text-black"
              >
                <Inlines nodes={b.children} />
              </h3>
            )
          case 'paragraph':
            return (
              <p key={i} className="mb-5">
                <Inlines nodes={b.children} />
              </p>
            )
          case 'list': {
            const Tag = b.ordered ? 'ol' : 'ul'
            return (
              <Tag
                key={i}
                className={`mb-6 space-y-2.5 pl-6 marker:text-primary ${b.ordered ? 'list-decimal marker:font-semibold' : 'list-disc'}`}
              >
                {b.items.map((item, j) => (
                  <li key={j} className="pl-1">
                    <Inlines nodes={item} />
                  </li>
                ))}
              </Tag>
            )
          }
          case 'callout':
            return (
              <aside key={i} className="my-8 rounded-2xl border border-orange-200 bg-orange-50/60 px-6 py-5 text-gray-800">
                {b.children.map((p, j) => (
                  <p key={j} className={j === b.children.length - 1 ? '' : 'mb-3'}>
                    <Inlines nodes={p} />
                  </p>
                ))}
              </aside>
            )
          case 'table':
            return (
              <div key={i} className="my-8 overflow-x-auto rounded-xl border border-gray-200">
                <table className="w-full min-w-[32rem] border-collapse text-left text-[0.95rem] leading-6">
                  <thead className="bg-gray-50">
                    <tr>
                      {b.header.map((cell, j) => (
                        <th key={j} scope="col" className="border-b border-gray-200 px-4 py-3 font-semibold text-gray-900">
                          <Inlines nodes={cell} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, r) => (
                      <tr key={r} className="border-b border-gray-100 last:border-0 align-top">
                        {row.map((cell, j) => (
                          <td key={j} className="px-4 py-3">
                            <Inlines nodes={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'image':
            return <BlogFigure key={i} src={b.src} alt={b.alt} caption={b.caption} priority={false} />
          case 'rule':
            return <hr key={i} className="my-10 border-gray-200" />
          case 'cta':
            return <InlineCta key={i} slug={slug} heading={ctaHeading} text={ctaText} placement="inline" />
        }
      })}
    </div>
  )
}
