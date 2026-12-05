import type { ServiceClient } from '@/lib/supabase/service'
import type { MatchProgress } from './progress'

export interface ProgressRecorder {
  /** Merges into what is already known and saves it. Never throws and never holds the run up. */
  (patch: Partial<MatchProgress>): void
  /** Resolves once everything recorded so far is written, so a final `done` cannot be overtaken. */
  flush(): Promise<void>
}

/**
 * Writes where a matching run is so the matches page can narrate it. Best effort: the screen falls back to its first
 * step if this table is missing or a write fails, and matching itself is never affected. The first call starts a new
 * run's row, replacing whatever the last one left.
 */
export function progressRecorder(db: ServiceClient, candidateId: string, enabled = true): ProgressRecorder {
  let state: MatchProgress = { stage: 'profile' }
  let first = true
  let queue: Promise<void> = Promise.resolve()

  const record = ((patch: Partial<MatchProgress>) => {
    if (!enabled) return
    state = { ...state, ...patch }
    const snapshot = state
    const starting = first
    first = false
    queue = queue.then(async () => {
      try {
        const { error } = await db.from('match_progress').upsert(
          {
            candidate_id: candidateId,
            progress: { ...snapshot },
            updated_at: new Date().toISOString(),
            ...(starting ? { run_started_at: new Date().toISOString() } : {}),
          },
          { onConflict: 'candidate_id' },
        )
        if (error) console.error('match progress write failed', { candidateId, error: error.message })
      } catch (err) {
        console.error('match progress write failed', { candidateId, err })
      }
    })
  }) as ProgressRecorder
  record.flush = () => queue
  return record
}
