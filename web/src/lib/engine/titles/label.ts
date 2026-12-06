/**
 * The model's reading of job titles the rules could not place, remembered in `title_profiles`.
 *
 * Titles are the one signal every job has, and the one the word rules are weakest at: the vocabulary is open-ended
 * and half of it is not English. So the rules answer when they are sure, and everything else is labelled here, a batch
 * of titles per model call, once per distinct title. The model reads the title only (no description, no company),
 * so a batch of 40 costs a few hundred tokens.
 */
import { generateText, Output } from 'ai'
import { z } from 'zod'
import { aiConfigured, fastModel, fastModelId, fastProviderOptions } from '@/lib/ai/models'
import { chunk } from '@/lib/db/paginate'
import { scopeRegionsFor } from '@/lib/match/score'
import type { ServiceClient } from '@/lib/supabase/service'
import { ROLE_FAMILIES, SENIORITIES, type RoleFamily, type Seniority } from '../classify'
import { loadDemand } from '../demand'
import { FAMILY_DEFINITIONS } from '../facts/job-facts'
import { mapLimit } from '../http'
import { cleanTitle, profileFromTitle, ROLE_SHAPES, titleKey, type TitleProfile } from '../title-profile'

export const LABEL_BATCH = 40
const LOOKUP_CHUNK = 200

const labelSchema = z.object({
  results: z.array(
    z.object({
      n: z.number().int().describe('The title number from the list'),
      family: z.enum(ROLE_FAMILIES).describe('The kind of work this title does. See the family definitions.'),
      shape: z.enum(ROLE_SHAPES).describe('How the role is shaped. See the shape guide.'),
      seniority: z.enum(SENIORITIES).nullable().describe('Level if the title shows one, else null'),
      confidence: z.enum(['high', 'low']).describe('"low" if the title is too vague, coded or ambiguous to say what the work is'),
    }),
  ),
})

const INSTRUCTIONS = [
  'You classify job titles. You see only the title, in any language, sometimes with codes, locations or gender tags such as (m/w/d) or H/F. Ignore those.',
  'For each title give the kind of work, the shape of the role and the level. Judge from the words alone.',
  'If you cannot tell what the work is (an internal code, a bare "Manager", "Open Application"), answer confidence "low" and do not guess. A wrong confident answer is worse than "low".',
  '',
  'Family:',
  ...ROLE_FAMILIES.map((f) => `- ${f}: ${FAMILY_DEFINITIONS[f]}`),
  '',
  'Shape:',
  '- ic: does the work themselves (Analyst, Planner, Buyer, Consultant, Specialist, Engineer, Nurse, Associate). A "Product Manager", "Account Manager" or "Relationship Manager" is ic: it is not a people-management job.',
  '- function_manager: leads a team or department within ONE function (Head of Finance, Engineering Manager, Director of Marketing, Warehouse Supervisor).',
  '- generalist: runs a whole site, country, region, branch or business instead of one function (General Manager, Country Manager, City Manager, Managing Director, Site Manager, Branch Manager, Area Manager). Give it the family of the business if the title names one, else "operations".',
  '- functional_exec: the C-level of one function (CTO, CFO, CMO, CPO, CISO).',
  'A bare "Director", "Vice President" or "Head" with nothing else is confidence "low".',
  '',
  `Level, if the title shows it: ${SENIORITIES.join(', ')}. null when it does not.`,
].join('\n')

export interface LabelUsage {
  input: number
  output: number
}

/** One model call for up to `LABEL_BATCH` titles. Returns a profile per input index; missing answers come back low. */
export async function labelTitleBatch(titles: string[]): Promise<{ profiles: TitleProfile[]; usage: LabelUsage }> {
  const list = titles.map((t, i) => `${i + 1}. ${cleanTitle(t) || t.slice(0, 160)}`).join('\n')
  const { output, usage } = await generateText({
    model: fastModel(),
    output: Output.object({ schema: labelSchema }),
    temperature: 0,
    providerOptions: fastProviderOptions(),
    prompt: `${INSTRUCTIONS}\n\nTitles:\n${list}`,
  })
  const answers = new Map(output.results.map((r) => [r.n, r]))
  const profiles = titles.map((title, i): TitleProfile => {
    const rules = profileFromTitle(title)
    const got = answers.get(i + 1)
    if (!got) return rules
    return {
      family: got.family as RoleFamily,
      shape: got.shape,
      // A level written in the title is the most reliable reading, the same policy the job facts use.
      seniority: rules.seniority ?? (got.seniority as Seniority | null),
      confidence: got.confidence,
    }
  })
  return { profiles, usage: { input: usage.inputTokens ?? 0, output: usage.outputTokens ?? 0 } }
}

type Row = { title_key: string; family: string; shape: string; seniority: string | null; confidence: string }

function fromRow(row: Row, title: string): TitleProfile {
  const rules = profileFromTitle(title)
  return {
    family: row.family as RoleFamily,
    shape: row.shape as TitleProfile['shape'],
    seniority: rules.seniority ?? (row.seniority as Seniority | null),
    confidence: row.confidence === 'high' ? 'high' : 'low',
  }
}

const toRow = (title: string, p: TitleProfile, model: string) => ({
  title_key: titleKey(title),
  family: p.family,
  shape: p.shape,
  seniority: p.seniority,
  confidence: p.confidence,
  model,
  labelled_at: new Date().toISOString(),
})

/** Cached labels for these titles. Titles with none are simply absent from the result. */
export async function cachedTitleProfiles(db: ServiceClient, titles: readonly string[]): Promise<Map<string, TitleProfile>> {
  const byKey = new Map(titles.map((t) => [titleKey(t), t]))
  const out = new Map<string, TitleProfile>()
  const parts = await mapLimit(chunk([...byKey.keys()], LOOKUP_CHUNK), 4, async (keys) => {
    const { data, error } = await db.from('title_profiles').select('title_key, family, shape, seniority, confidence').in('title_key', keys)
    if (error) throw error
    return (data ?? []) as Row[]
  })
  for (const part of parts) {
    if (part.status !== 'fulfilled') continue
    for (const row of part.value) out.set(row.title_key, fromRow(row, byKey.get(row.title_key) ?? row.title_key))
  }
  return out
}

/**
 * The best reading of each title: rules when they are sure, else the cached label, else (when `label` is on and a model
 * is configured) a fresh label that is saved for next time, else the rules' unsure guess. Keyed by `titleKey`.
 * Never throws on a provider failure: an unreadable title just stays unsure.
 */
export async function resolveTitleProfiles(
  db: ServiceClient,
  titles: readonly string[],
  options: { label?: boolean; concurrency?: number } = {},
): Promise<Map<string, TitleProfile>> {
  const out = new Map<string, TitleProfile>()
  const unsure = new Map<string, string>()
  for (const title of titles) {
    const key = titleKey(title)
    if (!key || out.has(key) || unsure.has(key)) continue
    const rules = profileFromTitle(title)
    if (rules.confidence === 'high') out.set(key, rules)
    else unsure.set(key, title)
  }
  if (!unsure.size) return out

  const cached = await cachedTitleProfiles(db, [...unsure.values()]).catch(() => new Map<string, TitleProfile>())
  for (const [key, title] of unsure) {
    const hit = cached.get(key)
    if (hit) {
      out.set(key, hit)
      unsure.delete(key)
    } else out.set(key, profileFromTitle(title))
  }
  if (!unsure.size || !options.label || !aiConfigured()) return out

  const model = fastModelId()
  await mapLimit(chunk([...unsure.values()], LABEL_BATCH), options.concurrency ?? 4, async (batch) => {
    const { profiles } = await labelTitleBatch(batch)
    batch.forEach((title, i) => out.set(titleKey(title), profiles[i]))
    await db.from('title_profiles').upsert(batch.map((title, i) => toRow(title, profiles[i], model)), { onConflict: 'title_key' })
  })
  return out
}

export interface LabelRunStats {
  picked: number
  byRules: number
  labelled: number
  failed: number
  tokens: LabelUsage
  lastError?: string
}

/**
 * Labels the next titles of live postings that have none, only for postings a candidate could be shown (see
 * `loadDemand`) unless `countries` is passed (`null` for all). Titles the rules now recognise are recorded without a
 * model call (so they leave the queue); the rest go to the model in batches. Safe to run from several workers: a label
 * is an upsert on the title.
 */
export async function labelPendingTitles(
  db: ServiceClient,
  options: { limit: number; concurrency?: number; deadlineMs?: number; countries?: readonly string[] | null },
): Promise<LabelRunStats> {
  const stats: LabelRunStats = { picked: 0, byRules: 0, labelled: 0, failed: 0, tokens: { input: 0, output: 0 } }
  const countries = options.countries === undefined ? await loadDemand(db).then((d) => (d ? [...d.keys()] : null)) : options.countries
  const { data, error } = await db.rpc('titles_needing_profile', {
    p_limit: options.limit,
    ...(countries ? { p_countries: [...countries], p_scope_regions: scopeRegionsFor([...countries]) } : {}),
  })
  if (error) throw error
  const titles = (data ?? []).map((r) => r.title)
  stats.picked = titles.length
  if (!titles.length) return stats

  const model = fastModelId()
  const rules = titles.map((title) => ({ title, profile: profileFromTitle(title) }))
  const sure = rules.filter((r) => r.profile.confidence === 'high')
  stats.byRules = sure.length
  for (const part of chunk(sure, 500)) {
    const { error: saveError } = await db.from('title_profiles').upsert(part.map((r) => toRow(r.title, r.profile, 'rules')), { onConflict: 'title_key' })
    if (saveError) throw saveError
  }
  if (!aiConfigured()) return stats

  const stopAt = options.deadlineMs ? Date.now() + options.deadlineMs : Infinity
  const unsure = rules.filter((r) => r.profile.confidence === 'low').map((r) => r.title)
  await mapLimit(chunk(unsure, LABEL_BATCH), options.concurrency ?? 6, async (batch) => {
    if (Date.now() > stopAt) return
    try {
      const { profiles, usage } = await labelTitleBatch(batch)
      stats.tokens.input += usage.input
      stats.tokens.output += usage.output
      const { error: saveError } = await db.from('title_profiles').upsert(batch.map((title, i) => toRow(title, profiles[i], model)), { onConflict: 'title_key' })
      if (saveError) throw saveError
      stats.labelled += batch.length
    } catch (err) {
      stats.failed += batch.length
      stats.lastError = String((err as { message?: string }).message ?? err).slice(0, 300)
    }
  })
  return stats
}
