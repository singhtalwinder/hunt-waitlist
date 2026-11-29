import { ImageResponse } from 'next/og'
import { getAllPosts, getPost } from '@/lib/blog/posts'

export const revalidate = false

const SIZE = { width: 1200, height: 630 }

export function generateStaticParams() {
  return getAllPosts().map((p) => ({ slug: p.slug }))
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const post = getPost(slug)
  const title = post?.title ?? 'The Hunt Blog'
  const category = post?.category ?? 'Blog'
  const fontSize = title.length > 70 ? 52 : title.length > 45 ? 62 : 72

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          background: '#ffffff',
          padding: '64px 72px',
          borderLeft: '16px solid #FF4500',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontSize: 40, fontWeight: 800, color: '#000' }}>
            hunt<span style={{ color: '#FF4500' }}>.</span>
          </div>
          <div
            style={{
              display: 'flex',
              fontSize: 24,
              fontWeight: 600,
              color: '#fff',
              background: '#FF4500',
              padding: '8px 22px',
              borderRadius: 999,
            }}
          >
            {category}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize, fontWeight: 800, lineHeight: 1.1, color: '#000', letterSpacing: -1 }}>{title}</div>
        <div style={{ display: 'flex', fontSize: 28, color: '#57534e' }}>Find the jobs you actually fit at hunt.careers</div>
      </div>
    ),
    SIZE,
  )
}
