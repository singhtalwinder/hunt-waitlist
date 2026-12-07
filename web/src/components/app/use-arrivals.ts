'use client'

import { useEffect, useRef, useState } from 'react'

/** Arrivals beyond this many all come in together, so a big batch doesn't take several seconds to finish. */
const MAX_STAGGER = 8

/**
 * Which matches showed up after the list first appeared (a "Load new jobs" run landing, say), and in what order, so they
 * can ease into the list one after another. Everything on screen when the list first renders, or when the tab changes,
 * is not an arrival: those just fade up as they always have.
 *
 * Cards sliding under a pointer that isn't moving leave some browsers showing the hover outline on a card the pointer
 * is no longer over (the hover state only refreshes when the mouse does). So while arrivals land, the list is marked
 * `data-quiet`, which cards use to hide their hover outline until the pointer actually moves. Put `list` and `onMove` on
 * the element that holds the cards, and give it the `group/list` class.
 */
export function useArrivals(ids: readonly string[], scope: string) {
  const [known, setKnown] = useState(() => ({ scope, ids: new Set(ids) }))
  const list = useRef<HTMLDivElement>(null)

  const arrivals = new Map<string, number>()
  if (known.scope === scope) for (const id of ids) if (!known.ids.has(id)) arrivals.set(id, Math.min(arrivals.size, MAX_STAGGER))
  const landing = arrivals.size > 0

  // Once this render is out, so the next one doesn't treat these as new again (and a new tab starts from what it shows).
  useEffect(() => {
    if (known.scope === scope && ids.every((id) => known.ids.has(id))) return
    // It has to follow the render that showed the arrivals (setting it during that render would hide them), and it
    // settles after one pass because the guard above then finds nothing new.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKnown({ scope, ids: new Set([...(known.scope === scope ? known.ids : []), ...ids]) })
  }, [known, scope, ids])

  useEffect(() => {
    if (landing && list.current) list.current.dataset.quiet = ''
  }, [landing])

  return {
    arrivals: arrivals as ReadonlyMap<string, number>,
    list,
    onMove: () => {
      if (list.current) delete list.current.dataset.quiet
    },
  }
}
