/**
 * Gemini Batch API, over plain REST (the AI SDK has no batch support).
 *
 * A batch is half the price of the same calls made one by one. In exchange Google answers within 24 hours (usually far
 * sooner) instead of in seconds, and drops a batch that is still unfinished after 48. So it suits work nobody is
 * waiting on: create a batch, remember its name, and come back later to collect the answers.
 *
 * Nothing here is specific to one task. Callers build the requests and read the answers; this file only submits,
 * polls and decodes. There is no limit on how often batches are created or how many run at once, so small batches
 * every few minutes are fine.
 */
import { z } from 'zod'

const BASE = 'https://generativelanguage.googleapis.com/v1beta'

/**
 * A `GenerateContentRequest`: what you would send to `generateContent`, with its field names in snake_case. Batch
 * requests are checked more loosely than live ones: `responseJsonSchema` is accepted and then ignored, so the model
 * answers in whatever shape it likes, while `response_json_schema` is applied. Use the snake_case names throughout.
 */
export interface GenerateContentRequest {
  contents: Array<{ role?: 'user' | 'model'; parts: Array<{ text: string }> }>
  generation_config?: Record<string, unknown>
}

/** A request for one JSON object matching `schema`. */
export function structuredRequest(
  prompt: string,
  options: { schema: z.ZodType; temperature?: number; maxOutputTokens?: number; thinkingLevel?: 'minimal' | null },
): GenerateContentRequest {
  return {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generation_config: {
      temperature: options.temperature ?? 0,
      ...(options.maxOutputTokens ? { max_output_tokens: options.maxOutputTokens } : {}),
      response_mime_type: 'application/json',
      response_json_schema: jsonSchemaFor(options.schema),
      ...(options.thinkingLevel ? { thinking_config: { thinking_level: options.thinkingLevel } } : {}),
    },
  }
}

export interface BatchItem {
  /** Your id for this request. Comes back with its answer. */
  key: string
  request: GenerateContentRequest
}

export type BatchState = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'expired'

export interface BatchAnswer {
  key: string
  text: string | null
  tokens: { input: number; output: number }
  error: string | null
}

export interface BatchStatus {
  name: string
  state: BatchState
  /** Present once `state` is `succeeded`. */
  answers: BatchAnswer[]
}

function apiKey(): string {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY
  if (!key) throw new Error('Batch requests need GOOGLE_GENERATIVE_AI_API_KEY')
  return key
}

async function call(path: string, init: { method: 'GET' | 'POST'; body?: unknown } = { method: 'GET' }): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}/${path}`, {
    method: init.method,
    headers: { 'x-goog-api-key': apiKey(), 'content-type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const text = await res.text()
  if (!res.ok) throw new BatchApiError(res.status, text.slice(0, 400))
  return text ? (JSON.parse(text) as Record<string, unknown>) : {}
}

export class BatchApiError extends Error {
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`Gemini batch API ${status}: ${detail}`)
  }
}

/** True when the provider refused because the account has no credit or quota, so nothing will work until it is topped up. */
export function isOutOfCredit(err: unknown): boolean {
  const message = String((err as { message?: string } | null)?.message ?? err)
  return /prepayment credits are depleted|billing|quota|RESOURCE_EXHAUSTED|\b429\b/i.test(message)
}

/** Submits a batch and returns its name (`batches/...`). Inline requests, so keep one batch under about 20 MB. */
export async function createBatch(model: string, displayName: string, items: BatchItem[]): Promise<string> {
  if (!items.length) throw new Error('A batch needs at least one request')
  const op = await call(`models/${model}:batchGenerateContent`, {
    method: 'POST',
    body: {
      batch: {
        display_name: displayName.slice(0, 120),
        input_config: { requests: { requests: items.map((item) => ({ request: item.request, metadata: { key: item.key } })) } },
      },
    },
  })
  const name = typeof op.name === 'string' ? op.name : null
  if (!name) throw new Error(`Batch was created but no name came back: ${JSON.stringify(op).slice(0, 300)}`)
  return name
}

const STATE_WORDS: Array<[RegExp, BatchState]> = [
  [/SUCCEEDED/i, 'succeeded'],
  [/FAILED/i, 'failed'],
  [/CANCEL/i, 'cancelled'],
  [/EXPIRED/i, 'expired'],
  [/RUNNING/i, 'running'],
  [/PENDING|QUEUED/i, 'pending'],
]

export function parseState(raw: unknown): BatchState {
  const text = String(raw ?? '')
  return STATE_WORDS.find(([re]) => re.test(text))?.[1] ?? 'pending'
}

const usageSchema = z.object({ promptTokenCount: z.number().optional(), candidatesTokenCount: z.number().optional(), thoughtsTokenCount: z.number().optional() }).optional()

/** Reads one entry of the batch's answers. Exported for tests. */
export function decodeAnswer(entry: unknown): BatchAnswer | null {
  const e = entry as { metadata?: { key?: string }; response?: Record<string, unknown>; error?: { message?: string } } | null
  const key = e?.metadata?.key
  if (!key) return null
  if (e?.error || !e?.response) return { key, text: null, tokens: { input: 0, output: 0 }, error: e?.error?.message ?? 'no response' }
  const candidates = e.response.candidates as Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }> | undefined
  const text = (candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('')
  const usage = usageSchema.safeParse(e.response.usageMetadata)
  const u = usage.success ? usage.data : undefined
  return {
    key,
    text: text || null,
    // Thinking tokens are billed as output.
    tokens: { input: u?.promptTokenCount ?? 0, output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) },
    error: text ? null : `empty answer (${candidates?.[0]?.finishReason ?? 'no candidate'})`,
  }
}

/** Where the answers sit in the operation. Google nests them twice for inline batches. */
function inlinedResponses(op: Record<string, unknown>): unknown[] {
  const response = (op.response ?? {}) as Record<string, unknown>
  const outer = (response.inlinedResponses ?? response.inlined_responses) as { inlinedResponses?: unknown[]; inlined_responses?: unknown[] } | unknown[] | undefined
  if (Array.isArray(outer)) return outer
  return outer?.inlinedResponses ?? outer?.inlined_responses ?? []
}

export async function getBatch(name: string): Promise<BatchStatus> {
  const op = await call(name)
  const metadata = (op.metadata ?? {}) as Record<string, unknown>
  const state = parseState(metadata.state ?? op.state)
  const answers = state === 'succeeded' ? inlinedResponses(op).map(decodeAnswer).filter((a): a is BatchAnswer => a !== null) : []
  return { name, state, answers }
}

export async function cancelBatch(name: string): Promise<void> {
  await call(`${name}:cancel`, { method: 'POST', body: {} })
}

export interface EmbeddingItem {
  /** Your id for this text. Comes back with its vector. */
  key: string
  text: string
}

export interface EmbeddingAnswer {
  key: string
  /** Not normalised: truncated vectors must be re-normalised before use. Null when the provider could not embed this text. */
  values: number[] | null
  tokens: number
  error: string | null
}

export interface EmbeddingBatchStatus {
  name: string
  state: BatchState
  /** Present once `state` is `succeeded`. */
  answers: EmbeddingAnswer[]
}

/**
 * Submits texts for embedding as one batch (half price, answered within hours; in practice minutes). The endpoint wants
 * the same snake_case names as the other batch calls. Inline requests, so keep one batch under about 20 MB.
 */
export async function createEmbeddingBatch(
  model: string,
  displayName: string,
  items: EmbeddingItem[],
  options: { taskType?: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY'; dimensions: number },
): Promise<string> {
  if (!items.length) throw new Error('A batch needs at least one text')
  const op = await call(`models/${model}:asyncBatchEmbedContent`, {
    method: 'POST',
    body: {
      batch: {
        display_name: displayName.slice(0, 120),
        input_config: {
          requests: {
            requests: items.map((item) => ({
              request: {
                model: `models/${model}`,
                content: { parts: [{ text: item.text }] },
                task_type: options.taskType ?? 'RETRIEVAL_DOCUMENT',
                output_dimensionality: options.dimensions,
              },
              metadata: { key: item.key },
            })),
          },
        },
      },
    },
  })
  const name = typeof op.name === 'string' ? op.name : null
  if (!name) throw new Error(`Embedding batch was created but no name came back: ${JSON.stringify(op).slice(0, 300)}`)
  return name
}

/** Reads one entry of an embedding batch's answers. Exported for tests. */
export function decodeEmbeddingAnswer(entry: unknown): EmbeddingAnswer | null {
  const e = entry as {
    metadata?: { key?: string }
    response?: { embedding?: { values?: unknown }; usageMetadata?: { promptTokenCount?: number } }
    error?: { message?: string }
  } | null
  const key = e?.metadata?.key
  if (!key) return null
  const values = e?.response?.embedding?.values
  if (e?.error || !Array.isArray(values) || !values.length || !values.every((v) => typeof v === 'number')) {
    return { key, values: null, tokens: 0, error: e?.error?.message ?? 'no embedding' }
  }
  return { key, values: values as number[], tokens: e?.response?.usageMetadata?.promptTokenCount ?? 0, error: null }
}

export async function getEmbeddingBatch(name: string): Promise<EmbeddingBatchStatus> {
  const op = await call(name)
  const metadata = (op.metadata ?? {}) as Record<string, unknown>
  const state = parseState(metadata.state ?? op.state)
  const answers = state === 'succeeded' ? inlinedResponses(op).map(decodeEmbeddingAnswer).filter((a): a is EmbeddingAnswer => a !== null) : []
  return { name, state, answers }
}

/** JSON Schema for `responseJsonSchema`, from the same zod schema the synchronous path validates with. */
export function jsonSchemaFor(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>
  void _ignored
  return rest
}
