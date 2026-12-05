/**
 * Two small things every model call site shares.
 *
 * 1. Outage detection. When the account is out of credit or over quota, every call fails the same way, and several
 *    call sites quietly turn a failure into "nothing found". For evaluating a company that is a wrong verdict, not a
 *    harmless one: it was recorded as "no readable job source" and not looked at again for 30 days. Call sites report
 *    the error here, and the evaluator asks whether one happened during its work.
 * 2. Token counts. Spend could only be seen on Google's bill. Call sites add their tokens under a label, and a task
 *    reads what it used with `trackUsage`, so each run can log its own model cost.
 *
 * State is per process, which is per task run: a run never sees another run's counts.
 */
import { isOutOfCredit } from './batch'
import { tokenCostUsd } from './models'

let lastOutageAt = 0

/** Call from a `catch` around a model call. Records the failure if it means the account cannot be used right now. */
export function noteAiError(err: unknown): void {
  if (isOutOfCredit(err)) lastOutageAt = Date.now()
}

/** True if a model call has failed for lack of credit or quota since `since` (a `Date.now()` value). */
export function aiOutageSince(since: number): boolean {
  return lastOutageAt >= since
}

/** Thrown when work was abandoned because the model could not be used. The work is left to be redone, not recorded as failed. */
export class AiUnavailableError extends Error {
  constructor(message = 'The model is unavailable (out of credit or over quota)') {
    super(message)
    this.name = 'AiUnavailableError'
  }
}

const usage = new Map<string, { calls: number; input: number; output: number }>()

export function recordUsage(label: string, tokens: { input?: number | null; output?: number | null }): void {
  const entry = usage.get(label) ?? { calls: 0, input: 0, output: 0 }
  entry.calls += 1
  entry.input += tokens.input ?? 0
  entry.output += tokens.output ?? 0
  usage.set(label, entry)
}

export interface UsageReport {
  calls: number
  inputTokens: number
  outputTokens: number
  /** At standard rates for `modelId`. */
  costUsd: number
  byLabel: Record<string, { calls: number; input: number; output: number }>
}

/** Starts counting; call the returned function to get what was used since. */
export function trackUsage(modelId: string): () => UsageReport {
  const before = new Map([...usage].map(([label, v]) => [label, { ...v }]))
  return () => {
    const byLabel: UsageReport['byLabel'] = {}
    let calls = 0
    let input = 0
    let output = 0
    for (const [label, now] of usage) {
      const was = before.get(label) ?? { calls: 0, input: 0, output: 0 }
      const diff = { calls: now.calls - was.calls, input: now.input - was.input, output: now.output - was.output }
      if (!diff.calls) continue
      byLabel[label] = diff
      calls += diff.calls
      input += diff.input
      output += diff.output
    }
    return { calls, inputTokens: input, outputTokens: output, costUsd: Number(tokenCostUsd(modelId, { input, output }).toFixed(4)), byLabel }
  }
}
