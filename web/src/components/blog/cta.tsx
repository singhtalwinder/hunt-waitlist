import Link from 'next/link'
import { ArrowRight, BellRing, Check } from 'lucide-react'
import { ctaHref } from '@/lib/blog/seo'

interface CtaProps {
  slug: string
  heading: string
  text: string
  placement: 'inline' | 'end'
}

const POINTS = [
  'Matched on real fit, not keywords',
  'Jobs pulled straight from company career pages, many not on LinkedIn',
  'We aim to alert you as soon as a new match is listed',
]

export function InlineCta({ slug, heading, text, placement }: CtaProps) {
  const isEnd = placement === 'end'
  return (
    <aside
      aria-label="Try Hunt"
      className={`my-10 rounded-2xl p-6 md:p-8 ${isEnd ? 'bg-black text-white' : 'border-2 border-primary bg-white shadow-lg shadow-orange-100'}`}
    >
      <p className={`mb-1 text-xs font-semibold uppercase tracking-wider ${isEnd ? 'text-orange-400' : 'text-primary'}`}>
        Try hunt.careers
      </p>
      <p className={`font-hunt mb-2 text-2xl font-bold leading-tight ${isEnd ? 'text-white' : 'text-black'}`}>{heading}</p>
      <p className={`mb-5 text-base leading-7 ${isEnd ? 'text-gray-300' : 'text-gray-600'}`}>{text}</p>
      <ul className="mb-6 space-y-2 text-sm">
        {POINTS.map((p) => (
          <li key={p} className={`flex items-start gap-2 ${isEnd ? 'text-gray-200' : 'text-gray-700'}`}>
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-500" strokeWidth={3} />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      <Link
        href={ctaHref(slug, placement)}
        className="inline-flex items-center gap-2 rounded-full bg-primary px-7 py-3 font-semibold text-white shadow-lg shadow-orange-500/25 transition-colors hover:bg-orange-600"
      >
        Find jobs I actually fit
        <ArrowRight className="h-4 w-4" />
      </Link>
      <p className={`mt-3 flex items-center gap-1.5 text-xs ${isEnd ? 'text-gray-400' : 'text-gray-500'}`}>
        <BellRing className="h-3.5 w-3.5" />
        Free to try. Upload a resume and see your matches.
      </p>
    </aside>
  )
}
