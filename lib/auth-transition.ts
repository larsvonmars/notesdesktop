/**
 * Login / logout transition.
 *
 * Signing in and out both swap the whole screen, which otherwise reads as a
 * hard cut (or, worse, a flash of blank workspace while the session clears).
 * `beginAuthTransition` raises a branded cover over the app, runs the actual
 * navigation *behind* it, then lifts the cover over the destination — so the
 * login card can rise in as the overlay leaves, and the workspace panes can
 * slide in on the way to the dashboard.
 *
 * A single `AuthTransitionLayer` in the root layout renders the cover and drives
 * the timeline in `app/styles/auth-transition.css`. The store below is a tiny
 * external store so callers (login page, settings, account menu) do not need a
 * provider and the overlay survives route changes.
 */

export type AuthTransitionKind = 'sign-in' | 'sign-out'

/** Added to <html> while the cover is fully opaque. */
export const AUTH_TRANSITION_ACTIVE_CLASS = 'auth-transition-active'

/** Added to <html> while the cover is lifting. */
export const AUTH_TRANSITION_LEAVING_CLASS = 'auth-transition-leaving'

/* Timings in ms, mirrored by the keyframes in auth-transition.css. */
export const AUTH_TRANSITION_COVER_MS = 420
export const AUTH_TRANSITION_MIN_VISIBLE_MS = 1050
export const AUTH_TRANSITION_EXIT_MS = 380

/** How long the workspace keeps its entrance animations after the cover lifts. */
export const AUTH_TRANSITION_REVEAL_HOLD_MS = 900

/** Safety valve in case the layer never finishes (e.g. a lost listener). */
const AUTH_TRANSITION_TIMEOUT_MS = 8000

export interface AuthTransitionOptions {
  /**
   * Runs once the cover is fully opaque: navigate here, or clear the session
   * and navigate. The cover stays up until the returned promise settles.
   */
  onCovered?: () => void | Promise<void>
}

export interface ActiveAuthTransition {
  kind: AuthTransitionKind
  onCovered?: () => void | Promise<void>
}

let active: ActiveAuthTransition | null = null
let resolvePending: (() => void) | null = null
let rejectPending: ((reason: unknown) => void) | null = null
let safetyTimer: ReturnType<typeof setTimeout> | null = null

const listeners = new Set<() => void>()

function emit(): void {
  listeners.forEach((listener) => listener())
}

export function subscribeToAuthTransition(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readAuthTransition(): ActiveAuthTransition | null {
  return active
}

function settle(error?: unknown): void {
  if (safetyTimer !== null) {
    clearTimeout(safetyTimer)
    safetyTimer = null
  }

  const resolve = resolvePending
  const reject = rejectPending
  resolvePending = null
  rejectPending = null
  active = null
  emit()

  if (error === undefined) resolve?.()
  else reject?.(error)
}

/** Called by the layer once the cover has fully lifted. */
export function completeAuthTransition(error?: unknown): void {
  settle(error)
}

function runWithoutOverlay(
  options: AuthTransitionOptions,
): Promise<void> {
  return Promise.resolve()
    .then(() => options.onCovered?.())
    .then(() => undefined)
}

/**
 * Raise the auth cover, run `onCovered` when covered, then lift it again.
 * Resolves once the transition is completely over.
 */
export function beginAuthTransition(
  kind: AuthTransitionKind,
  options: AuthTransitionOptions = {},
): Promise<void> {
  // SSR, tests, or a second click while a transition is running: never stack
  // covers, just let the caller navigate.
  if (typeof window === 'undefined' || active || listeners.size === 0) {
    return runWithoutOverlay(options)
  }

  return new Promise<void>((resolve, reject) => {
    resolvePending = resolve
    rejectPending = reject
    active = { kind, onCovered: options.onCovered }
    emit()

    safetyTimer = setTimeout(() => settle(), AUTH_TRANSITION_TIMEOUT_MS)
  })
}
