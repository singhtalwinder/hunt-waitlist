import * as Sentry from '@sentry/node'
import { tasks } from '@trigger.dev/sdk'

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.TRIGGER_ENV ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
    defaultIntegrations: false,
  })
}

// Only runs that exhausted their retries reach here; site-level scrape errors are data, not failures.
tasks.onFailure(async ({ ctx, error, task, payload }) => {
  if (!process.env.SENTRY_DSN) return
  Sentry.captureException(error, {
    tags: { task, environment: ctx.environment.slug },
    extra: { runId: ctx.run.id, attempt: ctx.attempt.number, payload },
  })
  await Sentry.flush(2000)
})
