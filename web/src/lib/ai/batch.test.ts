import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { decodeAnswer, decodeEmbeddingAnswer, isOutOfCredit, jsonSchemaFor, parseState, structuredRequest } from './batch'

describe('parseState', () => {
  it('reads the REST and SDK spellings', () => {
    expect(parseState('BATCH_STATE_SUCCEEDED')).toBe('succeeded')
    expect(parseState('JOB_STATE_SUCCEEDED')).toBe('succeeded')
    expect(parseState('BATCH_STATE_RUNNING')).toBe('running')
    expect(parseState('BATCH_STATE_PENDING')).toBe('pending')
    expect(parseState('BATCH_STATE_FAILED')).toBe('failed')
    expect(parseState('BATCH_STATE_CANCELLED')).toBe('cancelled')
    expect(parseState('BATCH_STATE_EXPIRED')).toBe('expired')
  })
  it('treats an unknown or missing state as still pending, never as finished', () => {
    expect(parseState(undefined)).toBe('pending')
    expect(parseState('SOMETHING_NEW')).toBe('pending')
  })
})

describe('decodeAnswer', () => {
  it('returns the text and bills thinking tokens as output', () => {
    const answer = decodeAnswer({
      metadata: { key: 'job-1' },
      response: {
        candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: '{"a":1}' }] } }],
        usageMetadata: { promptTokenCount: 1400, candidatesTokenCount: 190, thoughtsTokenCount: 10 },
      },
    })
    expect(answer).toEqual({ key: 'job-1', text: '{"a":1}', tokens: { input: 1400, output: 200 }, error: null })
  })
  it('reports a provider error against its key', () => {
    expect(decodeAnswer({ metadata: { key: 'job-2' }, error: { message: 'boom' } })).toMatchObject({ key: 'job-2', text: null, error: 'boom' })
  })
  it('reports an empty answer instead of pretending it is text', () => {
    const answer = decodeAnswer({ metadata: { key: 'job-3' }, response: { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] } })
    expect(answer?.text).toBeNull()
    expect(answer?.error).toContain('MAX_TOKENS')
  })
  it('skips an entry that carries no key, since it cannot be matched to a posting', () => {
    expect(decodeAnswer({ response: {} })).toBeNull()
  })
})

describe('decodeEmbeddingAnswer', () => {
  it('returns the vector and its input tokens against its key', () => {
    const answer = decodeEmbeddingAnswer({ metadata: { key: 'job-1' }, response: { embedding: { values: [0.1, -0.2, 0.3] }, usageMetadata: { promptTokenCount: 812 } } })
    expect(answer).toEqual({ key: 'job-1', values: [0.1, -0.2, 0.3], tokens: 812, error: null })
  })
  it('reports a provider error against its key', () => {
    expect(decodeEmbeddingAnswer({ metadata: { key: 'job-2' }, error: { message: 'bad input' } })).toEqual({ key: 'job-2', values: null, tokens: 0, error: 'bad input' })
  })
  it('does not accept an empty or malformed vector as an embedding', () => {
    expect(decodeEmbeddingAnswer({ metadata: { key: 'a' }, response: { embedding: { values: [] } } })?.values).toBeNull()
    expect(decodeEmbeddingAnswer({ metadata: { key: 'b' }, response: { embedding: { values: ['x', 1] } } })?.values).toBeNull()
    expect(decodeEmbeddingAnswer({ metadata: { key: 'c' }, response: {} })?.error).toBe('no embedding')
  })
  it('skips an entry that carries no key, since it cannot be matched to a job', () => {
    expect(decodeEmbeddingAnswer({ response: { embedding: { values: [1] } } })).toBeNull()
  })
})

describe('structuredRequest', () => {
  const request = structuredRequest('hello', { schema: z.object({ a: z.string().nullable() }), maxOutputTokens: 700, thinkingLevel: 'minimal' })
  it('uses the snake_case names the batch endpoint applies (camelCase schemas are silently ignored there)', () => {
    const config = request.generation_config as Record<string, unknown>
    expect(config.response_json_schema).toBeDefined()
    expect(config.response_mime_type).toBe('application/json')
    expect(config.max_output_tokens).toBe(700)
    expect(config.thinking_config).toEqual({ thinking_level: 'minimal' })
    expect(config).not.toHaveProperty('responseJsonSchema')
  })
  it('omits thinking settings for models that reject them', () => {
    const plain = structuredRequest('hello', { schema: z.object({}), thinkingLevel: null })
    expect(plain.generation_config).not.toHaveProperty('thinking_config')
  })
  it('turns a zod schema into plain JSON Schema', () => {
    const schema = jsonSchemaFor(z.object({ n: z.number().int() }))
    expect(schema).not.toHaveProperty('$schema')
    expect(schema).toMatchObject({ type: 'object', required: ['n'] })
  })
})

describe('isOutOfCredit', () => {
  it('recognises depleted credits and quota errors', () => {
    expect(isOutOfCredit(new Error('Your prepayment credits are depleted. Please go to AI Studio'))).toBe(true)
    expect(isOutOfCredit(new Error('Gemini batch API 429: RESOURCE_EXHAUSTED'))).toBe(true)
    expect(isOutOfCredit(new Error('socket hang up'))).toBe(false)
  })
})
