import 'server-only'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseFrontmatter } from './markdown'
import { parsePost, type Post } from './post'

export type { Post } from './post'

const CONTENT_DIR = path.join(process.cwd(), 'content', 'blog')

let cache: Post[] | undefined

/** All published posts, newest first. Drafts (`draft: true`) are excluded. */
export function getAllPosts(): Post[] {
  if (cache) return cache
  const posts: Post[] = []
  for (const file of readdirSync(CONTENT_DIR)) {
    if (!file.endsWith('.md')) continue
    const slug = file.replace(/\.md$/, '')
    const source = readFileSync(path.join(CONTENT_DIR, file), 'utf8')
    if (parseFrontmatter(source).data.draft === 'true') continue
    posts.push(parsePost(slug, source))
  }
  posts.sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order || a.slug.localeCompare(b.slug))
  cache = posts
  return posts
}

export function getPost(slug: string): Post | undefined {
  return getAllPosts().find((p) => p.slug === slug)
}

/** Explicit `related` first, then the same category, then newest, up to `limit`. */
export function getRelatedPosts(post: Post, limit = 3): Post[] {
  const all = getAllPosts().filter((p) => p.slug !== post.slug)
  const picked: Post[] = []
  const add = (p: Post | undefined) => {
    if (p && !picked.includes(p) && picked.length < limit) picked.push(p)
  }
  for (const slug of post.related) add(all.find((p) => p.slug === slug))
  for (const p of all.filter((p) => p.category === post.category)) add(p)
  for (const p of all) add(p)
  return picked
}
