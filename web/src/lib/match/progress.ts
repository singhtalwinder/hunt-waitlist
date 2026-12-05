/**
 * What the "finding your matches" screen shows. The stages mirror `matchCandidate`: the worker records each one as it
 * really starts, so the screen is never ahead of the matcher. Counts are deliberately left out (a small number reads as
 * failure). Nothing here touches the database, so client components can import it.
 */
export const MATCH_STAGES = ['profile', 'search', 'read', 'rules', 'rank', 'write'] as const
export type MatchStage = (typeof MATCH_STAGES)[number] | 'done'

export interface MatchProgress {
  stage: MatchStage
}

/** A progress row older than this belongs to a run that died, not to the one under way. */
export const PROGRESS_FRESH_MS = 300_000

/** The progress to show, or null when there is none for the run under way (a finished run's row is history). */
export function currentProgress(row: { progress: unknown; updated_at: string } | null | undefined, now = Date.now()): MatchProgress | null {
  if (!row || !row.progress || typeof row.progress !== 'object') return null
  const p = row.progress as Partial<MatchProgress>
  if (!p.stage || p.stage === 'done' || !(MATCH_STAGES as readonly string[]).includes(p.stage)) return null
  if (now - new Date(row.updated_at).getTime() > PROGRESS_FRESH_MS) return null
  return p as MatchProgress
}

/** Which step the matcher is really on. Nothing recorded yet (queued, or the first moments of the run) is the first. */
export function stageIndex(progress: MatchProgress | null): number {
  return Math.max(0, progress ? MATCH_STAGES.indexOf(progress.stage as (typeof MATCH_STAGES)[number]) : 0)
}

/**
 * How long a step stays on screen before the next one may show, so steps that finish between two checks still tick
 * over one at a time instead of several at once. The screen only ever lags the matcher, never leads it.
 */
export const MIN_STEP_MS = 900

/** How long a step's bar slice takes to get most of the way across, since how long a step really takes is not known. */
const CREEP_MS = 25_000

/**
 * 0 to 1 for the bar. Each step owns an equal slice. Within the current slice the bar keeps creeping forward, slower and
 * slower, and never reaches the next slice, so a long step still looks alive and the bar can never run ahead of the work.
 */
export function barFraction(step: number, msInStep: number): number {
  const slice = 1 / MATCH_STAGES.length
  const creep = 1 - Math.exp(-Math.max(0, msInStep) / CREEP_MS)
  return Math.min(0.98, step * slice + slice * 0.92 * creep)
}

export type StepState = 'done' | 'active' | 'pending'

export interface MatchStep {
  id: (typeof MATCH_STAGES)[number]
  title: string
  state: StepState
  /** What is happening now. Only the active step is explained. */
  note: string
}

const STEPS: Array<Pick<MatchStep, 'id' | 'title' | 'note'>> = [
  { id: 'profile', title: 'Reading your profile', note: 'Working out what kind of work you are after, and where you would be strongest.' },
  { id: 'search', title: 'Searching open roles', note: 'Looking through every open role for the ones closest to your profile that fit how and where you want to work.' },
  { id: 'read', title: 'Reading the fine print', note: 'Opening the postings to check language, experience and visa requirements.' },
  { id: 'rules', title: 'Applying your dealbreakers', note: 'Checking each posting against your dealbreakers and merging repeat listings.' },
  { id: 'rank', title: 'Judging the best fits', note: 'Reading the strongest roles against your experience and scoring how well each fits.' },
  { id: 'write', title: 'Writing why each one fits', note: 'Spelling out why each role suits you, and what might be a stretch.' },
]

/** The steps with where each one stands, given the step the screen is showing. */
export function buildSteps(active: number): MatchStep[] {
  return STEPS.map((step, i) => ({ ...step, state: i < active ? 'done' : i === active ? 'active' : 'pending' }))
}
