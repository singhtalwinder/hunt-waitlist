/**
 * Gives people who never uploaded a resume the skills their typed work history shows (skills are no longer asked for).
 *
 *   npm run candidates:skills             show what would be added; changes nothing
 *   npm run candidates:skills -- --apply  save it
 *
 * Only `parsed_profile.skills` (and `yearsExperience` where it is empty) change. It does not touch matches and does not
 * start a re-match, so nobody's list moves until their next run, when the skills are simply there.
 */
import { deriveSkills, needsDerivedSkills } from '../src/lib/candidate/derive-skills'
import { yearsFromHistory } from '../src/lib/candidate/history'
import { readProfile } from '../src/lib/candidate/profile'
import { createServiceClient } from '../src/lib/supabase/service'

const apply = process.argv.includes('--apply')
const db = createServiceClient()
const { data: rows, error } = await db.from('candidates').select('id, parsed_profile').not('onboarding_completed_at', 'is', null)
if (error) throw error
let changed = 0
for (const row of rows ?? []) {
  const profile = readProfile(row.parsed_profile)
  if (!profile || !needsDerivedSkills(profile)) continue
  const skills = await deriveSkills(profile)
  const years = profile.yearsExperience ?? yearsFromHistory(profile.experience)
  if (skills.length === profile.skills.length && years === profile.yearsExperience) continue
  changed += 1
  console.log(`${row.id.slice(0, 8)}  skills ${profile.skills.length} -> ${skills.length}: ${skills.slice(0, 8).join(', ')}  years ${profile.yearsExperience ?? '-'} -> ${years ?? '-'}`)
  if (!apply) continue
  const { error: updateError } = await db
    .from('candidates')
    .update({ parsed_profile: { ...(row.parsed_profile as object), skills, yearsExperience: years } })
    .eq('id', row.id)
  if (updateError) throw updateError
}
console.log(apply ? `Updated ${changed} candidates.` : `${changed} candidates would change. Dry run; pass --apply to save.`)
