/**
 * How the title-based rules in `classify.ts` and the model's job facts combine into the one value matching uses.
 *
 * These are provisional policies, chosen from what the rules and model each get wrong, and meant to be replaced by
 * whichever scores best against the hand-labelled answer key (`npm run facts:review -- score`).
 *
 * Seniority: a level written in the title is the most reliable thing we have, so the rules win when they fire. They
 * return null for most titles ("Account Executive", "Software Engineer"), and there the model fills the gap from the
 * description's years and scope.
 *
 * Role family: the rules match keywords in the title and fall back to "other" (39% of jobs). A rule hit is kept
 * because it is usually right, but "other" is replaced by the model's reading of the actual work.
 */
export type Policy = 'rules' | 'model' | 'merged'

export function mergeSeniority(rules: string | null, model: string | null, policy: Policy = 'merged'): string | null {
  if (policy === 'rules') return rules
  if (policy === 'model') return model ?? rules
  return rules ?? model
}

export function mergeRoleFamily(rules: string | null, model: string | null, policy: Policy = 'merged'): string | null {
  if (policy === 'rules') return rules
  if (policy === 'model') return model ?? rules
  return !rules || rules === 'other' ? (model ?? rules) : rules
}
