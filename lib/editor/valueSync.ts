/**
 * Deciding when an incoming `value` may replace the editor DOM.
 *
 * The rich text editor owns the DOM while the user types; every change is
 * emitted to the host, which debounces a save and only later hands the note row
 * back through `value`. If a save resolves *after* the user typed more, that
 * incoming value is an echo of the snapshot that was saved — older than what is
 * on screen. Applying it (or deferring it until blur and applying it then)
 * silently reverts the keystrokes typed while the save was in flight.
 *
 * Only two signals make `value` authoritative: the document identity changed
 * (a real note switch) or the host bumped its external revision after adopting
 * a body written elsewhere (another device, Chat). Everything else is a save
 * echo and must leave the buffer alone — including the draft → saved promotion,
 * whose row merely holds the draft snapshot that was just persisted.
 */
export type ValueSyncAction = 'ignore' | 'defer' | 'apply'

export interface ValueSyncInput {
  /** The incoming `value` prop (already sanitized). */
  incoming: string
  /** The value the editor last applied to, or emitted from, the DOM. */
  lastApplied: string
  /** The editor now shows a different document. */
  documentChanged: boolean
  /** The host adopted an external change and bumped its value revision. */
  externalRevisionChanged: boolean
  /** No value has been applied to the DOM yet (initial mount). */
  firstSync: boolean
  /** The editor element currently owns the focus. */
  hasFocus: boolean
}

export function resolveValueSync(input: ValueSyncInput): ValueSyncAction {
  const authoritative = input.documentChanged || input.externalRevisionChanged || input.firstSync

  // A save echo: the host merely re-rendered the body it already had.
  if (!authoritative) return 'ignore'

  // Authoritative but identical — nothing to do.
  if (input.incoming === input.lastApplied) return 'ignore'

  // Never yank the DOM from under the caret for an external edit; apply it when
  // the user leaves the editor. A different document always wins.
  const deferWhileFocused = input.hasFocus && !input.documentChanged && !input.firstSync
  return deferWhileFocused ? 'defer' : 'apply'
}
