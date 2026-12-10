'use client'

import { useEffect, useRef, useState } from 'react'
import {
  STARTUP_SPLASH_PENDING_CLASS,
  hasPlayedStartupSplash,
  markStartupSplashPlayed,
} from '@/lib/startup'

/** Length of the CSS timeline in milliseconds; the overlay unmounts just after. */
const TIMELINE_MS = 1500
const UNMOUNT_GRACE_MS = 60

/**
 * With "reduce motion" the animation is skipped and only a short, static beat
 * separates the splash from the workspace.
 */
const REDUCED_MOTION_HOLD_MS = 420

/**
 * Node positions trace an "M" across the mark. Delays make the dots land in
 * step with the stroke being drawn.
 */
const MARK_NODES = [
  { cx: 7.5, cy: 25.5, delay: 0.1 },
  { cx: 11.5, cy: 8.5, delay: 0.22 },
  { cx: 16, cy: 18, delay: 0.34 },
  { cx: 20.5, cy: 8.5, delay: 0.46 },
  { cx: 24.5, cy: 25.5, delay: 0.58 },
]

const MARK_PATH = 'M7.5 25.5 L11.5 8.5 L16 18 L20.5 8.5 L24.5 25.5'

/**
 * Cold-start animation: the mark draws itself, the wordmark settles in, and a
 * hairline finishes before the whole layer dissolves into the workspace.
 *
 * The layer is server-rendered so it is visible from the very first paint. The
 * boot script in `app/layout.tsx` decides whether <html> carries the pending
 * class; without it the stylesheet keeps this hidden, so a reload later in the
 * same session never flashes. The gate is also snapped to a ref on mount so
 * React Strict Mode's double effect cannot cut the animation short.
 */
export default function StartupSplash() {
  const [mounted, setMounted] = useState(true)
  const alreadyPlayed = useRef(hasPlayedStartupSplash())

  useEffect(() => {
    const root = document.documentElement
    const shouldPlay =
      root.classList.contains(STARTUP_SPLASH_PENDING_CLASS) && !alreadyPlayed.current

    // No class means the boot script already decided against animating; the
    // stylesheet keeps the layer hidden, so there is nothing to clean up.
    if (!shouldPlay) return

    markStartupSplashPlayed()

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const hold = reduceMotion ? REDUCED_MOTION_HOLD_MS : TIMELINE_MS + UNMOUNT_GRACE_MS

    const timer = window.setTimeout(() => {
      root.classList.remove(STARTUP_SPLASH_PENDING_CLASS)
      setMounted(false)
    }, hold)

    // The class is intentionally left in place on early unmount: in dev Strict
    // Mode the effect re-runs immediately, and clearing it here would cancel
    // the animation before it ever starts.
    return () => window.clearTimeout(timer)
  }, [])

  if (!mounted) return null

  return (
    <div className="startup-splash" role="status" aria-live="polite">
      <span className="sr-only">Starting MindViz Notes…</span>

      <div className="startup-splash__stage" aria-hidden="true">
        <div className="startup-splash__tile">
          <svg className="startup-splash__mark" viewBox="4 5 24 24" focusable="false">
            <path className="startup-splash__stroke" d={MARK_PATH} />
            {MARK_NODES.map((node) => (
              <circle
                key={`${node.cx}-${node.cy}`}
                className="startup-splash__node"
                cx={node.cx}
                cy={node.cy}
                r="2.35"
                style={{ animationDelay: `${node.delay}s` }}
              />
            ))}
          </svg>
        </div>

        <p className="startup-splash__wordmark">MindViz Notes</p>
        <p className="startup-splash__subtitle">Getting your workspace ready</p>

        <span className="startup-splash__track">
          <span className="startup-splash__track-fill" />
        </span>
      </div>
    </div>
  )
}
