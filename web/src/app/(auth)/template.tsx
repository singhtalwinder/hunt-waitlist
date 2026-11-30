import { PageCrossfade } from '@/components/motion/page-transition'

export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <PageCrossfade>
      <div>{children}</div>
    </PageCrossfade>
  )
}
