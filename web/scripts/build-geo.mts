/**
 * Builds src/lib/match/geo-data.json, the place lookup for countries `place.ts` has no hand-written table for.
 *
 *   npm run geo:build [dir]    dir holds cities15000.txt and admin1CodesASCII.txt from https://download.geonames.org/export/dump/
 *                              (downloaded to /tmp/geo when missing)
 *
 * Per country (GeoNames data, CC BY 4.0):
 *   a  region name -> region code (the first-level division: state, province, county, ...)
 *   c  city name   -> region code, for cities of 15,000 people or more (the largest wins when two share a name)
 *   r  region code -> codes of regions with a city within NEAR_KM of one of its own: a person in one can commute to the other
 * The countries in `place.ts`'s hand-written tables are skipped; those are checked by hand and stay as they are.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLACED_COUNTRIES, normPlace } from '../src/lib/match/place'

const dir = process.argv[2] ?? '/tmp/geo'
const NEAR_KM = 60
/** Exonyms and local spellings ("Milano", "Wien") only for cities this big: in smaller ones they are mostly noise. */
const ALT_MIN_POPULATION = 100_000
const REGION_SUFFIX = /\s+(region|province|prefecture|state|governorate|district|county|department|oblast|municipality|canton|division|territory|metropolitan|capital)$/

if (!existsSync(join(dir, 'cities15000.txt'))) {
  mkdirSync(dir, { recursive: true })
  for (const f of ['cities15000.zip', 'admin1CodesASCII.txt']) execFileSync('curl', ['-sSfLo', join(dir, f), `https://download.geonames.org/export/dump/${f}`])
  execFileSync('unzip', ['-oq', join(dir, 'cities15000.zip'), '-d', dir])
}

const skip = new Set(PLACED_COUNTRIES)
type Entry = { a: Record<string, string>; c: Record<string, string>; r: Record<string, string[]> }
const out: Record<string, Entry> = {}
const entry = (cc: string) => (out[cc] ??= { a: {}, c: {}, r: {} })

// Region names. A name must stay on one region: when two regions claim it, neither is kept.
const regionCode = new Map<string, string>()
for (const line of readFileSync(join(dir, 'admin1CodesASCII.txt'), 'utf8').split('\n')) {
  const [key, name, ascii] = line.split('\t')
  if (!key) continue
  const [cc, code] = key.split('.')
  if (skip.has(cc)) continue
  regionCode.set(key, code)
  const names = new Set<string>()
  for (const n of [name, ascii]) {
    const base = normPlace(n)
    if (base.length < 3) continue
    names.add(base)
    const bare = base.replace(REGION_SUFFIX, '')
    if (bare.length >= 3) names.add(bare)
  }
  const e = entry(cc)
  for (const n of names) {
    if (e.a[n] && e.a[n] !== code) e.a[n] = ''
    else e.a[n] = code
  }
}
for (const e of Object.values(out)) for (const n of Object.keys(e.a)) if (!e.a[n]) delete e.a[n]

type City = { name: string; ascii: string; alts: string[]; lat: number; lon: number; pop: number; cc: string; region: string }
const cities: City[] = []
for (const line of readFileSync(join(dir, 'cities15000.txt'), 'utf8').split('\n')) {
  const f = line.split('\t')
  if (f.length < 15) continue
  const cc = f[8]
  if (skip.has(cc) || !f[10] || !regionCode.has(`${cc}.${f[10]}`)) continue
  cities.push({ name: f[1], ascii: f[2], alts: f[3].split(','), lat: +f[4], lon: +f[5], pop: +f[14], cc, region: f[10] })
}
// Biggest first, so the biggest city keeps a name two cities share.
cities.sort((a, b) => b.pop - a.pop)
for (const city of cities) {
  const e = entry(city.cc)
  const names = new Set([normPlace(city.name), normPlace(city.ascii)])
  if (city.pop >= ALT_MIN_POPULATION) for (const alt of city.alts) names.add(normPlace(alt))
  for (const n of names) {
    // At least four letters of Latin text: shorter names ("la", "ba") are words and codes in other places' listings.
    if (n.length < 4 || !/[a-z]{3}/.test(n)) continue
    // A region's own name stays with the region, and the biggest city keeps a name two cities share.
    if (e.a[n] || e.c[n]) continue
    e.c[n] = city.region
  }
}

// Which regions are close enough to commute between.
const rad = Math.PI / 180
const km = (a: City, b: City) => {
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}
const byCountry = new Map<string, City[]>()
for (const c of cities) byCountry.set(c.cc, [...(byCountry.get(c.cc) ?? []), c])
for (const [cc, list] of byCountry) {
  const near = new Map<string, Set<string>>()
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i].region === list[j].region || km(list[i], list[j]) > NEAR_KM) continue
      for (const [x, y] of [[list[i].region, list[j].region], [list[j].region, list[i].region]]) near.set(x, (near.get(x) ?? new Set()).add(y))
    }
  }
  for (const [region, others] of near) entry(cc).r[region] = [...others].sort()
}

const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)))
const path = new URL('../src/lib/match/geo-data.json', import.meta.url)
writeFileSync(path, JSON.stringify(sorted))
const size = JSON.stringify(sorted).length
console.log(`${Object.keys(sorted).length} countries, ${cities.length} cities, ${(size / 1e6).toFixed(2)} MB`)
