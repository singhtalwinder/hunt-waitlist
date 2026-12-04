import type { ServiceClient } from '@/lib/supabase/service'

const SHIFT_WORD = String.raw`(?:\d(?:st|nd|rd|th)|first|second|third|[def]|weekend|night|day|evening|graveyard|swing)`
const SHIFT_ONLY = new RegExp(
  String.raw`^(?:part[- ]?time\s+)?(?:${SHIFT_WORD}\s+)*(?:or\s+${SHIFT_WORD}\s+)*(?:shift|nights?|days?)s?$`,
  'i',
)
const TRAILING_SHIFT = new RegExp(
  String.raw`,?\s+(?:part[- ]?time\s+)?(?:(?:${SHIFT_WORD}|various|all)\s+)*(?:or\s+${SHIFT_WORD}\s+)*(?:shift|nights?|days?)s?$`,
  'i',
)
const LEADING_SHIFT = new RegExp(String.raw`^(?:part[- ]?time\s+)?(?:${SHIFT_WORD}\s+)+shift\s+`, 'i')
const ROLE =
  /\b(engineer|engineering|manager|director|designer|analyst|scientist|specialist|technician|operator|developer|programmer|accountant|nurse|representative|coordinator|consultant|architect|officer|associate|intern|chef|cook|electrician|mechanic|driver|teacher|recruiter|counsel|attorney|underwriter|planner|buyer|stylist|hairstylist|therapist|pharmacist|physician|supervisor|superintendent|principal|professor|lecturer|lead|head|chief|president|partner|staff|executive|assistant|administrator|researcher|writer|editor|producer|handler|machinist|welder|plumber|carpenter|installer|inspector|controller|marketer|salesperson)\b/i
const LOCATION_PART = /^(?:remote|hybrid|onsite|on-site|uk|us|usa|nyc|emea|apac|eu|london|new york)$/i
const SMALL = new Set(['a', 'an', 'and', 'at', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'vs'])

function looksShouting(s: string): boolean {
  const letters = s.replace(/[^A-Za-z]/g, '')
  if (letters.length < 8) return false
  return letters.replace(/[^A-Z]/g, '').length / letters.length > 0.85
}

function displayCase(s: string): string {
  if (!looksShouting(s)) return s
  return s
    .toLowerCase()
    .split(/\s+/)
    .map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ')
}

function stripSchedule(s: string): string {
  return s.replace(TRAILING_SHIFT, '').replace(LEADING_SHIFT, '').replace(/\s+/g, ' ').trim()
}

function isNoisePart(s: string): boolean {
  const t = stripSchedule(s)
  if (!t || t.length < 3) return true
  if (SHIFT_ONLY.test(s) || SHIFT_ONLY.test(t)) return true
  if (LOCATION_PART.test(t)) return true
  if (/^\d/.test(t) && !ROLE.test(t)) return true
  return false
}

function isJunkTitle(t: string): boolean {
  const k = t.toLowerCase()
  if (t.length < 4 || t.length > 60) return true
  if (SHIFT_ONLY.test(k)) return true
  if (/\bfellowships?\b/.test(k)) return true
  if (/\b(programa de|banco de talentos|drive the future)\b/.test(k)) return true
  if (/\best[áa]gios?\b/.test(k) || /\bapprentissage\b/.test(k)) return true
  if (/^(internship|internships|stage)s?\b/.test(k)) return true
  if (/^(growth|research|compliance|operations|sales|marketing|engineering|product|quality|maintenance|production|logistics)$/.test(k)) return true
  if (t.split(/\s+/).length === 1 && !ROLE.test(t)) return true
  return false
}

function partScore(p: string): number {
  if (isNoisePart(p) || isJunkTitle(stripSchedule(p))) return -10
  const t = stripSchedule(p)
  let s = 0
  if (ROLE.test(t)) s += 4
  const words = t.split(/\s+/).length
  if (words >= 2 && words <= 6) s += 2
  else if (words === 1) s += 0
  else s -= 1
  if (looksShouting(t)) s -= 2
  return s
}

/** Job titles come with locations, teams, shifts and remote tags bolted on. Strip those so one role reads as one entry. */
export function cleanTitle(raw: string): string | null {
  const stripped = raw.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!stripped) return null
  const parts = stripped.split(/\s*[-–—|@]\s+/).map((p) => p.trim()).filter(Boolean)
  let best = parts[0] ?? ''
  let bestScore = -Infinity
  for (const p of parts) {
    const score = partScore(p)
    if (score > bestScore) {
      bestScore = score
      best = p
    }
  }
  if (bestScore < 0) return null
  const t = displayCase(stripSchedule(best))
  if (!t || isJunkTitle(t) || isNoisePart(t)) return null
  return t
}

/**
 * Collapses raw titles to distinct clean ones (case-insensitive), most common first. When a query is given,
 * titles starting with it come before titles merely containing it.
 */
export function rankTitles(raw: string[], query: string, limit: number, minCount = 1): string[] {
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
    .filter(([, e]) => e.count >= minCount)
    .sort(([ka, a], [kb, b]) => Number(kb.startsWith(q)) - Number(ka.startsWith(q)) || b.count - a.count || ka.localeCompare(kb))
    .slice(0, limit)
    .map(([, e]) => [...e.forms.entries()].sort((a, b) => b[1] - a[1])[0][0])
}

const CORPUS_TTL_MS = 10 * 60 * 1000
/** Unique cleaned titles kept in memory so typing never waits on a table scan. */
const CORPUS_SIZE = 400
let corpus: { at: number; titles: string[] } | null = null

/** Filter an already-cleaned title list. Prefix matches come first, same as `rankTitles`. */
export function filterTitles(titles: string[], query: string, limit: number): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return titles.slice(0, limit)
  return titles
    .filter((t) => t.toLowerCase().includes(q))
    .sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q)) || a.localeCompare(b))
    .slice(0, limit)
}

async function loadTitleCorpus(db: ServiceClient): Promise<string[]> {
  if (corpus && Date.now() - corpus.at < CORPUS_TTL_MS) return corpus.titles
  const { data } = await db.from('jobs').select('title').eq('status', 'active').order('first_seen_at', { ascending: false }).limit(4000)
  const titles = rankTitles((data ?? []).map((r) => r.title), '', CORPUS_SIZE, 1)
  corpus = { at: Date.now(), titles }
  return titles
}

/**
 * Titles from the jobs we've collected. Empty query: the most common ones, enough of them that the picker
 * can filter locally as they type. A typed query is answered from that list; the slow ILIKE scan is only a
 * fallback when the corpus has almost nothing for the query.
 */
export async function searchJobTitles(db: ServiceClient, query: string, limit = 12): Promise<string[]> {
  const q = query.trim().slice(0, 60)
  const titles = await loadTitleCorpus(db)
  if (!q) return titles.slice(0, limit)
  const fromCorpus = filterTitles(titles, q, limit)
  if (fromCorpus.length >= 6) return fromCorpus
  const escaped = q.replace(/[\\%_]/g, (c) => `\\${c}`)
  const { data } = await db.from('jobs').select('title').eq('status', 'active').ilike('title', `%${escaped}%`).limit(400)
  const extra = rankTitles((data ?? []).map((r) => r.title), q, limit)
  const seen = new Set(fromCorpus.map((t) => t.toLowerCase()))
  return [...fromCorpus, ...extra.filter((t) => !seen.has(t.toLowerCase()))].slice(0, limit)
}
