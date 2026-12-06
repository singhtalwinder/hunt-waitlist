import type { ServiceClient } from '@/lib/supabase/service'
import type { Recipe } from '../types'
import { SEED_BOARDS } from './industry-seeds'
import { seedBoardRecipe } from './sources'

/** The recipe of each seeded board, by company domain. A board URL no adapter reads is left out. */
export function seedBoardRecipes(boards: Readonly<Record<string, string | Recipe>> = SEED_BOARDS): [domain: string, recipe: Recipe][] {
  return Object.entries(boards).flatMap(([domain, board]): [string, Recipe][] => {
    const recipe = seedBoardRecipe(board)
    return recipe ? [[domain.toLowerCase(), recipe]] : []
  })
}

/**
 * Hands each seeded employer its known board, including employers we already track. `addCandidates` leaves a known
 * domain untouched, so AIA and HKEX, rejected as "site unreachable" before the board was known, would never see it.
 * Only a company with no hint yet and no job source is touched, and the hint is written once, so a board that fails
 * evaluation is not put back in the queue every day. Returns the companies queued for another look.
 */
export async function applySeedBoards(db: ServiceClient, boards: Readonly<Record<string, string | Recipe>> = SEED_BOARDS): Promise<number> {
  let queued = 0
  for (const [domain, recipe] of seedBoardRecipes(boards)) {
    const { data, error } = await db
      .from('companies')
      // The reason it was last rejected stays until the next evaluation overwrites it, so the admin queue still says why.
      .update({ discovery_hint: recipe as never, status: 'candidate', evaluated_at: null, evaluation_claimed_at: null })
      .eq('domain', domain)
      .in('status', ['candidate', 'rejected'])
      .is('discovery_hint', null)
      .select('id')
    if (error) throw error
    queued += data?.length ?? 0
  }
  return queued
}
