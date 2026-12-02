import type { NextConfig } from 'next'
import { withSentryConfig } from '@sentry/nextjs/config'

const posthogHost = new URL(process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com').hostname
const posthogAssets = posthogHost.replace('.i.posthog.com', '-assets.i.posthog.com')

const nextConfig: NextConfig = {
  serverExternalPackages: ['playwright', 'playwright-core'],
  skipTrailingSlashRedirect: true,
  experimental: {
    serverActions: {
      bodySizeLimit: '6mb',
    },
    optimizePackageImports: ['@solar-icons/react'],
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  async rewrites() {
    return [
      { source: '/ingest/static/:path*', destination: `https://${posthogAssets}/static/:path*` },
      { source: '/ingest/array/:path*', destination: `https://${posthogAssets}/array/:path*` },
      { source: '/ingest/:path*', destination: `https://${posthogHost}/:path*` },
    ]
  },
}

export default withSentryConfig(nextConfig, {
  silent: !process.env.CI,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
})
