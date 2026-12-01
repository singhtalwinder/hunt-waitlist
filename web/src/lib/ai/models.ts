import { google, type GoogleEmbeddingModelOptions } from '@ai-sdk/google'
import { embedMany } from 'ai'

export const EMBEDDING_DIMENSIONS = 768

/** Cheap model for extraction, normalisation and resume parsing. */
export function fastModel() {
  return google(fastModelId())
}

export function fastModelId(): string {
  return process.env.AI_MODEL_FAST ?? 'gemini-3.5-flash-lite'
}

/** Stronger model for match judgements and explanations. */
export function smartModel() {
  return google(process.env.AI_MODEL_SMART ?? 'gemini-3.8-flash')
}

export function smartModelId(): string {
  return process.env.AI_MODEL_SMART ?? 'gemini-3.8-flash'
}

export function aiConfigured(): boolean {
  return !!process.env.GOOGLE_GENERATIVE_AI_API_KEY
}

export async function embedTexts(
  values: string[],
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY' = 'RETRIEVAL_DOCUMENT',
): Promise<number[][]> {
  if (!values.length) return []
  const { embeddings } = await embedMany({
    model: google.embedding(process.env.AI_EMBEDDING_MODEL ?? 'gemini-embedding-2'),
    values: values.map((v) => v.slice(0, 8000)),
    maxParallelCalls: 2,
    providerOptions: {
      google: { outputDimensionality: EMBEDDING_DIMENSIONS, taskType } satisfies GoogleEmbeddingModelOptions,
    },
  })
  return embeddings.map(normalize)
}

/** Truncated Matryoshka embeddings must be re-normalised for cosine distance. */
function normalize(vector: number[]): number[] {
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1
  return vector.map((v) => v / norm)
}

export function toPgVector(vector: number[]): string {
  return `[${vector.map((v) => Number(v.toFixed(6))).join(',')}]`
}
