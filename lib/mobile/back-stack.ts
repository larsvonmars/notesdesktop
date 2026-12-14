/**
 * A small stack of "back" handlers.
 *
 * Android's system back gesture needs to close whatever is on top — a sheet,
 * a dialog, the navigation drawer, or the open note — before it leaves the
 * app. Components push a handler while they are open and remove it on close;
 * the most recently pushed handler that reports success wins, which matches
 * the visual stacking order (dialogs portal in after their opener).
 */

export type BackHandler = () => boolean | void

interface Entry {
  id: symbol
  handler: BackHandler
}

const handlers: Entry[] = []

/** Register a handler. Returns an unsubscribe function. */
export function pushBackHandler(handler: BackHandler): () => void {
  const id = Symbol('back-handler')
  handlers.push({ id, handler })
  let active = true

  return () => {
    if (!active) return
    active = false
    const index = handlers.findIndex((entry) => entry.id === id)
    if (index >= 0) handlers.splice(index, 1)
  }
}

/**
 * Ask the topmost handler to consume a back press.
 * Returns false when nothing handled it, so the caller can exit the app.
 */
export function handleBackPress(): boolean {
  for (let index = handlers.length - 1; index >= 0; index -= 1) {
    try {
      // A handler that closes something counts as handled unless it
      // explicitly opts out with `false`.
      if (handlers[index].handler() !== false) return true
    } catch (error) {
      console.error('Back handler failed:', error)
    }
  }
  return false
}

/** Number of registered handlers (test/debug helper). */
export function backHandlerCount(): number {
  return handlers.length
}

/** Remove every handler (tests only). */
export function resetBackHandlers(): void {
  handlers.length = 0
}
