import { concurrencyLimit } from '@trigger.dev/sdk'

/** Headless Chromium is memory-hungry and the slowest path; keep only a few running anywhere. */
export const browserLimit = concurrencyLimit({ name: 'browser', total: 3 })

/** Shared across every task that calls the model API, to stay under provider rate limits. */
export const llmLimit = concurrencyLimit({ name: 'llm', total: 6 })
