import { defineConfig } from '@trigger.dev/sdk'
import { playwright } from '@trigger.dev/build/extensions/playwright'
import { additionalFiles, syncEnvVars } from '@trigger.dev/build/extensions/core'

const SYNCED_ENV = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_SITE_URL',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'AI_MODEL_FAST',
  'AI_MODEL_SMART',
  'AI_SMART_THINKING',
  'AI_EMBEDDING_MODEL',
  'JOB_PLACES',
  'JOB_FACTS_DAILY_CAP',
  'EMBED_DAILY_CAP',
  'EVALUATE_HOURLY_CAP',
  'UNSUBSCRIBE_SECRET',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'EMAIL_REPLY_TO',
  'EMAIL_FEEDBACK_FROM',
  'EMAIL_FEEDBACK_REPLY_TO',
  'ALERT_EMAIL',
  'TWEET_EMAIL',
  'TWEET_RESEND_API_KEY',
  'SENTRY_DSN',
  'DRY_RUN',
  'WORKDAY_PROXY_URL',
  'LOGO_DEV_SECRET_KEY',
  'LOGO_DEV_MAX_LOOKUPS',
]

export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? 'proj_lkhkxtfzbzcyhuuhtgtv',
  runtime: 'node',
  logLevel: 'info',
  dirs: ['./src/trigger'],
  maxDuration: 900,
  machine: 'small-1x',
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 5_000,
      maxTimeoutInMs: 120_000,
      factor: 3,
      randomize: true,
    },
  },
  build: {
    external: ['playwright', 'playwright-core'],
    extensions: [
      playwright({ browsers: ['chromium'] }),
      additionalFiles({ files: ['public/email/hunt-mark.png'] }),
      syncEnvVars(async () =>
        SYNCED_ENV.filter((name) => process.env[name]).map((name) => ({
          name,
          value: process.env[name] as string,
        })),
      ),
    ],
  },
})
