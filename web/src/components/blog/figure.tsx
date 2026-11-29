import { readSvgSize } from '@/lib/blog/images'

interface FigureProps {
  src: string
  alt: string
  caption: string
  priority: boolean
}

/** A responsive figure. Uses a plain img so the SVG itself is crawlable and indexable as an image. */
export function BlogFigure({ src, alt, caption }: FigureProps) {
  const size = readSvgSize(src)
  return (
    <figure className="my-10">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        width={size?.width}
        height={size?.height}
        loading="lazy"
        decoding="async"
        className="h-auto w-full rounded-2xl border border-gray-200"
      />
      {caption && <figcaption className="mt-3 text-center text-sm leading-6 text-gray-500">{caption}</figcaption>}
    </figure>
  )
}
