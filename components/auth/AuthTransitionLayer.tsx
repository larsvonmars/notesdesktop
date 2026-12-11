'use client'

import { useEffect, useSyncExternalStore } from 'react'
import {
  AUTH_TRANSITION_ACTIVE_CLASS,
  AUTH_TRANSITION_COVER_MS,
  AUTH_TRANSITION_EXIT_MS,
  AUTH_TRANSITION_LEAVING_CLASS,
  AUTH_TRANSITION_MIN_VISIBLE_MS,
  AUTH_TRANSITION_REVEAL_HOLD_MS,
  completeAuthTransition,
  readAuthTransition,
  subscribeToAuthTransition,
  type ActiveAuthTransition,
} from '@/lib/auth-transition'
import { STARTUP_REVEAL_CLASS } from '@/lib/startup'

/** Node delays for the M mark, mirroring the splash's drawing rhythm. */
const MARK_NODES = [
  { cx: 7.5, cy: 25.5, delay: 0.14 },
  { cx: 11.5, cy: 8.5, delay: 0.22 },
  { cx: 16, cy: 18, delay: 0.3 },
  { cx: 20.5, cy: 8.5, delay: 0.38 },
  { cx: 24.5, cy: 25.5, delay: 0.46 },
]

/**
 * The full-screen cover used when signing in or out.
 *
 * Timeline: fade in → tile + mark + copy animate → at `COVER_MS` the caller
 * navigates (or clears the session) invisibly behind it → once the minimum
 * visible time has passed, the cover lifts. On sign-in the workspace panes get
 * `startup-reveal` as it lifts so the dashboard slides in rather than popping.
 */
export default function AuthTransitionLayer() {
  const transition = useSyncExternalStore<ActiveAuthTransition | null>(
    subscribeToAuthTransition,
    readAuthTransition,
    () => null,
  )

  useEffect(() => {
    if (!transition) return

    const root = document.documentElement
    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const coverMs = reduceMotion ? 90 : AUTH_TRANSITION_COVER_MS
    const minVisibleMs = reduceMotion ? 320 : AUTH_TRANSITION_MIN_VISIBLE_MS
    const exitMs = reduceMotion ? 120 : AUTH_TRANSITION_EXIT_MS

    root.classList.add(AUTH_TRANSITION_ACTIVE_CLASS)
    root.classList.remove(AUTH_TRANSITION_LEAVING_CLASS)

    const timers: ReturnType<typeof setTimeout>[] = []
    let disposed = false
    let covered = false
    let minVisiblePassed = false
    let exiting = false
    let failure: unknown
    let hasFailure = false

    const clearTimers = () => {
      timers.forEach((timer) => clearTimeout(timer))
      timers.length = 0
    }

    const runExit = () => {
      if (disposed || exiting) return
      exiting = true

      root.classList.remove(AUTH_TRANSITION_ACTIVE_CLASS)
      root.classList.add(AUTH_TRANSITION_LEAVING_CLASS)
      if (transition.kind === 'sign-in') {
        root.classList.add(STARTUP_REVEAL_CLASS)
        // Held independently of the layer's lifetime so the panes can finish
        // their entrance even after the cover has been removed.
        window.setTimeout(() => {
          root.classList.remove(STARTUP_REVEAL_CLASS)
        }, AUTH_TRANSITION_REVEAL_HOLD_MS)
      }

      timers.push(
        setTimeout(() => {
          root.classList.remove(AUTH_TRANSITION_LEAVING_CLASS)
          completeAuthTransition(hasFailure ? failure : undefined)
        }, exitMs),
      )
    }

    const maybeExit = () => {
      if (covered && minVisiblePassed) runExit()
    }

    // Navigate while the screen is fully covered.
    timers.push(
      setTimeout(() => {
        Promise.resolve()
          .then(() => transition.onCovered?.())
          .catch((error) => {
            failure = error
            hasFailure = true
          })
          .finally(() => {
            covered = true
            maybeExit()
          })
      }, coverMs),
    )

    // Keep the scene up long enough to read, even on a fast network.
    timers.push(
      setTimeout(() => {
        minVisiblePassed = true
        maybeExit()
      }, minVisibleMs),
    )

    return () => {
      disposed = true
      clearTimers()
      // Classes are reset here as well as after the exit so a torn-down effect
      // can never leave the cover claimed. Strict Mode re-runs this effect
      // immediately and simply claims them again.
      root.classList.remove(AUTH_TRANSITION_ACTIVE_CLASS, AUTH_TRANSITION_LEAVING_CLASS)
    }
  }, [transition])

  if (!transition) return null

  const isSignIn = transition.kind === 'sign-in'

  return (
    <div className="auth-transition" role="status" aria-live="polite">
      <span className="sr-only">
        {isSignIn ? 'Welcome back. Opening your workspace…' : 'Signing out of MindViz Notes…'}
      </span>

      <div className="brand-cover" aria-hidden="true">
        <div className="brand-cover__tile">
          <svg className="brand-cover__mark" viewBox="4 5 24 24" focusable="false">
            <path
              className="brand-cover__stroke"
              d="M7.5 25.5 L11.5 8.5 L16 18 L20.5 8.5 L24.5 25.5"
            />
            {MARK_NODES.map((node) => (
              <circle
                key={`${node.cx}-${node.cy}`}
                className="brand-cover__node"
                cx={node.cx}
                cy={node.cy}
                r="2.35"
                style={{ animationDelay: `${node.delay}s` }}
              />
            ))}
          </svg>
        </div>

        <p className="brand-cover__title">{isSignIn ? 'Welcome back' : 'Signing out'}</p>
        <p className="brand-cover__caption">
          {isSignIn ? 'Opening your workspace' : 'See you next time'}
        </p>

        <span className="brand-cover__track">
          <span className="brand-cover__fill" />
        </span>
      </div>
    </div>
  )
}
