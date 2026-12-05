import { BlogFooter, BlogHeader } from '@/components/blog/shell'

export default function CompaniesLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white">
      <BlogHeader />
      {children}
      <BlogFooter />
    </div>
  )
}
