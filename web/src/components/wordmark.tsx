import Image from 'next/image'
import { cn } from '@/lib/utils'

/** Lowercase hunt. with the orange period — the only form of the wordmark. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-hunt font-bold', className)}>
      hunt<span className="text-primary">.</span>
    </span>
  )
}

/** Paper-plane icon + wordmark lockup used in headers and footers. */
export function BrandMark({
  className,
  wordmarkClassName,
  iconSize = 32,
  priority = false,
}: {
  className?: string
  wordmarkClassName?: string
  iconSize?: number
  priority?: boolean
}) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Image src="/paper.png" alt="" width={iconSize} height={iconSize} priority={priority} />
      <Wordmark className={wordmarkClassName} />
    </span>
  )
}
