import { PageExit } from '@/components/motion/page-transition'

/** Admin pages stream in behind loading skeletons, so the page only needs a soft exit; the skeleton hands off to the content. */
export default function AdminTemplate({ children }: { children: React.ReactNode }) {
  return (
    <PageExit>
      <div>{children}</div>
    </PageExit>
  )
}
