
import { createClient } from '@supabase/supabase-js'
const db = createClient(process.env.URL, process.env.KEY, { auth: { persistSession: false } })
const { count: open } = await db.from('jobs').select('id', { count: 'exact', head: true }).neq('status','closed')
const { count: unenriched } = await db.from('jobs').select('id', { count: 'exact', head: true }).neq('status','closed').is('enriched_at', null)
const { count: unembedded } = await db.from('jobs').select('id', { count: 'exact', head: true }).neq('status','closed').is('embedding', null)
const { count: newSinceScrape } = await db.from('jobs').select('id', { count: 'exact', head: true }).gte('first_seen_at', '2026-11-30T11:45:00Z')
const { count: updatedSince } = await db.from('jobs').select('id', { count: 'exact', head: true }).gte('last_seen_at', '2026-11-30T11:45:00Z')
console.log(JSON.stringify({ open, unenriched, unembedded, newSinceScrape, updatedSince }, null, 2))
