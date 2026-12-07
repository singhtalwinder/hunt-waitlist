import { google, type GoogleEmbeddingModelOptions } from '@ai-sdk/google'
import { embedMany } from 'ai'

export const EMBEDDING_DIMENSIONS = 768

/** Cheap model for extraction, normalisation and resume parsing. */
export function fastModel(modelId: string = fastModelId()) {
  return google(modelId)
}

export function fastModelId(): string {
  return process.env.AI_MODEL_FAST ?? 'gemini-3.5-flash-lite'
}

/**
 * Keeps thinking to a minimum for extraction, where reasoning tokens are billed as output and add nothing.
 * Gemini 3 and newer take a level; 2.5 Flash-Lite already defaults to no thinking, and rejects a level.
 */
export function fastProviderOptions(modelId: string = fastModelId()): { google: { thinkingConfig?: { thinkingLevel: 'minimal' } } } {
  return /^gemini-(3|4)/.test(modelId) ? { google: { thinkingConfig: { thinkingLevel: 'minimal' } } } : { google: {} }
}

interface Price {
  /** USD per million input tokens. */
  in: number
  /** USD per million output tokens, thinking included. */
  out: number
}

/** USD per million tokens, standard tier. Used only for the cost lines in logs; the bill is Google's. */
export const MODEL_PRICES: Record<string, Price & { from?: { date: string } & Price }> = {
  'gemini-2.5-flash-lite': { in: 0.1, out: 0.4 },
  'gemini-3.1-flash-lite': { in: 0.25, out: 1.5 },
  'gemini-3.5-flash-lite': { in: 0.3, out: 2.5 },
  // Introductory price until the end of 2026, doubling on 1 January 2027 (ai.google.dev/gemini-api/docs/pricing).
  'gemini-3.8-flash': { in: 0.75, out: 3.75, from: { date: '2027-01-01', in: 1.5, out: 7.5 } },
}

function priceOf(modelId: string, at: Date): Price {
  const entry = MODEL_PRICES[modelId] ?? MODEL_PRICES['gemini-3.5-flash-lite']
  return entry.from && at.getTime() >= Date.parse(entry.from.date) ? entry.from : entry
}

/** What these tokens cost at standard rates (batch is half of this). Unknown models are priced like the current default. */
export function tokenCostUsd(modelId: string, tokens: { input: number; output: number }, at: Date = new Date()): number {
  const price = priceOf(modelId, at)
  return (tokens.input * price.in + tokens.output * price.out) / 1e6
}

/** Stronger model for match judgements and explanations. */
export function smartModel() {
  return google(smartModelId())
}

export function smartModelId(): string {
  return process.env.AI_MODEL_SMART ?? 'gemini-3.8-flash'
}

export function aiConfigured(): boolean {
  return !!process.env.GOOGLE_GENERATIVE_AI_API_KEY
}

/** USD per million input tokens of text for `gemini-embedding-2`, standard tier (batch is half of this). */
export const EMBEDDING_USD_PER_MILLION = 0.2

export function embeddingCostUsd(tokens: number): number {
  return (tokens * EMBEDDING_USD_PER_MILLION) / 1e6
}

/** The model that turns job and candidate text into vectors. Jobs and candidates must use the same one. */
export function embeddingModelId(): string {
  return process.env.AI_EMBEDDING_MODEL ?? 'gemini-embedding-2'
}

export async function embedTexts(
  values: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT',
): Promise<number[][]> {
  if (!values.length) return []
  const { embeddings } = await embedMany({
    model: google.embedding(embeddingModelId()),
    values: values.map((v) => v.slice(0, 8000)),
    maxParallelCalls: 2,
    providerOptions: {
      google: { outputDimensionality: EMBEDDING_DIMENSIONS, taskType } satisfies GoogleEmbeddingModelOptions,
    },
  })
  return embeddings.map(normalize)
}

/** Truncated Matryoshka embeddings must be re-normalised for cosine distance. */
export function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1
  return vector.map((v) => v / norm)
}

export function toPgVector(vector: number[]): string {
  return `[${vector.map((v) => Number(v.toFixed(6))).join(',')}]`
}
