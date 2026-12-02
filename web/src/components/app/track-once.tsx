'use client'

import { useEffect } from 'react'
import posthog from 'posthog-js'
import { recordProductEvent } from '@/lib/analytics/actions'
import { clientContext } from '@/lib/analytics/context'
import type { ProductEventName } from '@/lib/analytics/events'

/** PostHog plus a first-party row, so the admin tracking page and PostHog stay in step. */
export function capture(name: ProductEventName, properties?: Record<string, unknown>) {
  const props = { ...clientContext(), ...properties }
  posthog.capture(name, props)
  void recordProductEvent(name, props)
}

/**
 * Fires once per browser tab session. `onceKey` is the sessionStorage flag; without it, filter
 * changes and React strict mode would count the same visit many times.
 */
export function TrackOnce({
  name,
  onceKey,
  properties,
}: {
  name: ProductEventName
  onceKey: string
  properties?: Record<string, unknown>
}) {
  useEffect(() => {
    try {
      if (sessionStorage.getItem(onceKey)) return
      sessionStorage.setItem(onceKey, '1')
    } catch {
      // Private mode can throw; still record this mount.
    }
    capture(name, properties)
    // One shot on mount: properties are the landing values, not later filter changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return null
}
