import { ViewTransition } from 'react'

/**
 * Route-change motion, built on React's <ViewTransition> (animated by the browser's View Transitions
 * API; browsers without it just swap instantly). The matching CSS lives in globals.css.
 *
 * `default="none"` keeps these from animating during unrelated transitions such as router.refresh().
 */

/** The outgoing page (or loading skeleton) fades away softly. New content that appears by itself, like a stagger, needs only this. */
export function PageExit({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition exit="page-out" default="none">
      {children}
    </ViewTransition>
  )
}

/** Old page fades out while the new one rises in. Use in a template.tsx (remounts per navigation), never a layout. */
export function PageCrossfade({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page-in" exit="page-out" default="none">
      {children}
    </ViewTransition>
  )
}
