import type { ServiceClient } from '@/lib/supabase/service'

/** Job titles come with locations, teams and remote tags bolted on. Strip those so one role reads as one entry. */
export function cleanTitle(raw: string): string | null {
  const t = raw
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .split(/\s+[-–—|@]\s+/)[0]
    .replace(/\s+/g, ' ')
    .trim()
  return t.length >= 3 && t.length <= 60 ? t : null
}

/**
 * Collapses raw titles to distinct clean ones (case-insensitive), most common first. When a query is given,
 * titles starting with it come before titles merely containing it.
 */
export function rankTitles(raw: string[], query: string, limit: number): string[] {
  const q = query.trim().toLowerCase()
  const seen = new Map<string, { count: number; forms: Map<string, number> }>()
  for (const r of raw) {
    const t = cleanTitle(r)
    if (!t) continue
    const key = t.toLowerCase()
    if (q && !key.includes(q)) continue
    const entry = seen.get(key) ?? { count: 0, forms: new Map() }
    entry.count++
    entry.forms.set(t, (entry.forms.get(t) ?? 0) + 1)
    seen.set(key, entry)
  }
  return [...seen.entries()]
    .sort(([ka, a], [kb, b]) => Number(kb.startsWith(q)) - Number(ka.startsWith(q)) || b.count - a.count || ka.localeCompare(kb))
    .slice(0, limit)
    .map(([, e]) => [...e.forms.entries()].sort((a, b) => b[1] - a[1])[0][0])
}

const POPULAR_TTL_MS = 10 * 60 * 1000
let popular: { at: number; titles: string[] } | null = null

/** Titles from the jobs we've collected. With no query: the most common ones right now. */
export async function searchJobTitles(db: ServiceClient, query: string, limit = 12): Promise<string[]> {
  const q = query.trim().slice(0, 60)
  if (!q) {
    if (popular && Date.now() - popular.at < POPULAR_TTL_MS) return popular.titles.slice(0, limit)
    const { data } = await db.from('jobs').select('title').eq('status', 'active').order('first_seen_at', { ascending: false }).limit(4000)
    const titles = rankTitles((data ?? []).map((r) => r.title), '', 30)
    popular = { at: Date.now(), titles }
    return titles.slice(0, limit)
  }
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data } = await db.from('jobs').select('title').eq('status', 'active').ilike('title', `%${escaped}%`).limit(1500)
  return rankTitles((data ?? []).map((r) => r.title), q, limit)
}
