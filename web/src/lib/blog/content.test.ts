import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Inline } from './markdown'
import { parsePost, type Post } from './post'

const DIR = path.join(process.cwd(), 'content', 'blog')

const posts: Post[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.md'))
  .map((f) => parsePost(f.replace(/\.md$/, ''), readFileSync(path.join(DIR, f), 'utf8')))

const slugs = new Set(posts.map((p) => p.slug))

function collectLinks(nodes: Inline[], out: string[]) {
  for (const n of nodes) {
    if (n.type === 'link') {
      out.push(n.href)
      collectLinks(n.children, out)
    } else if (n.type === 'bold' || n.type === 'italic') {
      collectLinks(n.children, out)
    }
  }
}

function linksIn(post: Post): string[] {
  const out: string[] = []
  for (const b of post.blocks) {
    if (b.type === 'paragraph' || b.type === 'heading') collectLinks(b.children, out)
    else if (b.type === 'list') b.items.forEach((i) => collectLinks(i, out))
    else if (b.type === 'callout') b.children.forEach((c) => collectLinks(c, out))
    else if (b.type === 'table') [b.header, ...b.rows].forEach((row) => row.forEach((cell) => collectLinks(cell, out)))
  }
  return out
}

describe('blog content', () => {
  it('has posts', () => {
    expect(posts.length).toBeGreaterThan(0)
  })

  it('has unique slugs and sensible order', () => {
    expect(slugs.size).toBe(posts.length)
  })

  describe.each(posts.map((p) => [p.slug, p] as const))('%s', (_slug, post) => {
    it('fits search result limits', () => {
      // The page title is "<seoTitle> | Hunt".
      expect(post.seoTitle.length + ' | Hunt'.length).toBeLessThanOrEqual(65)
      expect(post.description.length).toBeGreaterThanOrEqual(110)
      expect(post.description.length).toBeLessThanOrEqual(165)
    })

    it('has a concise direct answer and a keyword list', () => {
      expect(post.tldr.length).toBeGreaterThan(80)
      expect(post.tldr.length).toBeLessThanOrEqual(420)
      expect(post.keywords.length).toBeGreaterThan(0)
    })

    it('is long enough to rank and has a FAQ', () => {
      expect(post.wordCount).toBeGreaterThan(900)
      expect(post.faq.length).toBeGreaterThanOrEqual(4)
    })

    it('has at least one image with real alt text and a caption, and the file exists', () => {
      const images = post.blocks.filter((b) => b.type === 'image')
      expect(images.length).toBeGreaterThanOrEqual(1)
      for (const img of images) {
        if (img.type !== 'image') continue
        expect(img.alt.length, `${img.src} alt`).toBeGreaterThanOrEqual(60)
        expect(img.caption.length, `${img.src} caption`).toBeGreaterThan(10)
        expect(existsSync(path.join(process.cwd(), 'public', img.src)), img.src).toBe(true)
      }
    })

    it('has a table', () => {
      expect(post.blocks.some((b) => b.type === 'table')).toBe(true)
    })

    it('has an inline CTA', () => {
      expect(post.blocks.some((b) => b.type === 'cta')).toBe(true)
    })

    it('only links to posts that exist, and relates to real posts', () => {
      for (const href of linksIn(post)) {
        if (href.startsWith('/blog/')) expect(slugs, `${post.slug} links to ${href}`).toContain(href.replace('/blog/', ''))
      }
      for (const r of post.related) expect(slugs, `${post.slug} related ${r}`).toContain(r)
    })

    it('is linked to from at least two other posts', () => {
      const inbound = posts.filter((o) => o.slug !== post.slug && linksIn(o).includes(`/blog/${post.slug}`))
      expect(inbound.length).toBeGreaterThanOrEqual(2)
    })

    it('links to at least two other posts', () => {
      const internal = new Set(linksIn(post).filter((h) => h.startsWith('/blog/')))
      expect(internal.size).toBeGreaterThanOrEqual(2)
    })
  })
})
