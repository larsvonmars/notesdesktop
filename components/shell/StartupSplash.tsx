'use client'

import { useEffect, useRef, useState } from 'react'
import {
  STARTUP_REVEAL_CLASS,
  STARTUP_SPLASH_PENDING_CLASS,
  hasPlayedStartupSplash,
  markStartupSplashPlayed,
} from '@/lib/startup'

/**
 * Cold-start choreography, mirrored by `app/styles/startup-splash.css`:
 *
 *   0.00s  backdrop + dot grid + halo breathe in
 *   0.08s  the mark's tile lands
 *   0.16s  the M stroke draws itself, nodes pop along it
 *   0.50s  the wordmark letters rise, one after another
 *   0.85s  mind-map satellites draw outward from the mark
 *   1.05s  subtitle + rules + progress hairline
 *   1.55s  a soft pulse ring leaves the tile
 *   1.90s  stage zooms/fades, workspace panes start sliding into place
 *   2.40s  overlay is gone
 */
const TIMELINE_MS = 2400
const REVEAL_AT_MS = 1900
/** How long the workspace keeps animating elements that mount late. */
const REVEAL_HOLD_MS = 1300

/** Reduced motion: a brief, static beat, then straight to the workspace. */
const REDUCED_REVEAL_AT_MS = 150
const REDUCED_TIMELINE_MS = 450
const REDUCED_CLEANUP_MS = 900

const WORDMARK = 'MindViz Notes'

/** Central mark: five nodes trace an "M". */
const MARK_NODES = [
  { cx: 7.5, cy: 25.5, delay: 0.26 },
  { cx: 11.5, cy: 8.5, delay: 0.36 },
  { cx: 16, cy: 18, delay: 0.46 },
  { cx: 20.5, cy: 8.5, delay: 0.56 },
  { cx: 24.5, cy: 25.5, delay: 0.66 },
]

const MARK_PATH = 'M7.5 25.5 L11.5 8.5 L16 18 L20.5 8.5 L24.5 25.5'

/**
 * Satellite nodes of the opening mind map, in a 360×360 field around the mark.
 * The first three branch off the centre; the outer pair continues a branch, so
 * the scene reads as a small map growing rather than a star.
 */
interface Satellite {
  x: number
  y: number
  r: number
  /** Index of the satellite this link branches from; roots start at centre. */
  fromIndex?: number
}

const SATELLITES: Satellite[] = [
  { x: 78, y: 128, r: 3.2 },
  { x: 270, y: 118, r: 2.8 },
  { x: 180, y: 48, r: 2.6 },
  { x: 26, y: 232, r: 2.4, fromIndex: 0 },
  { x: 334, y: 244, r: 3.4, fromIndex: 1 },
]

/**
 * The splash is server-rendered so it covers the very first paint. The boot
 * script in `app/layout.tsx` flags fresh sessions on <html>; without that flag
 * the stylesheet keeps the whole scene hidden, so reloads later in the same
 * session never flash. The gate is snapshotted into a ref because React Strict
 * Mode re-runs effects: the second run must still play the timeline.
 */
export default function StartupSplash() {
  const [visible, setVisible] = useState(true)
  const alreadyPlayed = useRef(hasPlayedStartupSplash())

  useEffect(() => {
    const root = document.documentElement
    const shouldPlay =
      root.classList.contains(STARTUP_SPLASH_PENDING_CLASS) && !alreadyPlayed.current

    // No flag means the boot script already decided against animating; the
    // stylesheet keeps the layer hidden, so there is nothing to clean up.
    if (!shouldPlay) return

    markStartupSplashPlayed()

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const revealAt = reduceMotion ? REDUCED_REVEAL_AT_MS : REVEAL_AT_MS
    const hideAt = reduceMotion ? REDUCED_TIMELINE_MS : TIMELINE_MS
    const cleanupAt = reduceMotion
      ? REDUCED_CLEANUP_MS
      : REVEAL_AT_MS + REVEAL_HOLD_MS

    // Hand the eye over to the workspace while the splash is still dissolving.
    const revealTimer = window.setTimeout(() => {
      root.classList.add(STARTUP_REVEAL_CLASS)
    }, revealAt)

    const hideTimer = window.setTimeout(() => {
      root.classList.remove(STARTUP_SPLASH_PENDING_CLASS)
      setVisible(false)
    }, hideAt)

    const cleanupTimer = window.setTimeout(() => {
      root.classList.remove(STARTUP_REVEAL_CLASS)
    }, cleanupAt)

    // Classes are intentionally not cleared here: in dev Strict Mode the effect
    // re-runs immediately, and clearing them would cancel the animation.
    return () => {
      window.clearTimeout(revealTimer)
      window.clearTimeout(hideTimer)
      window.clearTimeout(cleanupTimer)
    }
  }, [])

  if (!visible) return null

  return (
    <div className="startup-splash" role="status" aria-live="polite">
      <span className="sr-only">Starting MindViz Notes…</span>

      <div className="startup-splash__grid" aria-hidden="true" />
      <div className="startup-splash__glow" aria-hidden="true" />

      <div className="startup-splash__stage" aria-hidden="true">
        <div className="startup-splash__mark-area">
          {/* Mind map growing outward from the mark. */}
          <svg
            className="startup-splash__constellation"
            viewBox="0 0 360 360"
            aria-hidden="true"
            focusable="false"
          >
            {SATELLITES.map((satellite, index) => {
              const source =
                satellite.fromIndex === undefined
                  ? null
                  : SATELLITES[satellite.fromIndex]
              return (
                <line
                  key={`link-${satellite.x}-${satellite.y}`}
                  className="startup-splash__link"
                  x1={source ? source.x : 180}
                  y1={source ? source.y : 180}
                  x2={satellite.x}
                  y2={satellite.y}
                  pathLength={1}
                  style={{ animationDelay: `${0.85 + index * 0.08}s` }}
                />
              )
            })}
            {SATELLITES.map((satellite, index) => (
              <circle
                key={`node-${satellite.x}-${satellite.y}`}
                className="startup-splash__satellite"
                cx={satellite.x}
                cy={satellite.y}
                r={satellite.r}
                style={{ animationDelay: `${1.04 + index * 0.08}s` }}
              />
            ))}
          </svg>

          <span className="startup-splash__bloom" />
          <span className="startup-splash__pulse" />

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
        </div>

        <p className="startup-splash__wordmark">
          {WORDMARK.split('').map((character, index) => (
            <span
              key={`${character}-${index}`}
              className="startup-splash__letter"
              style={{ animationDelay: `${0.5 + index * 0.03}s` }}
            >
              {character === ' ' ? '\u00A0' : character}
            </span>
          ))}
        </p>

        <p className="startup-splash__subtitle">
          <span className="startup-splash__rule startup-splash__rule--left" aria-hidden="true" />
          <span className="startup-splash__subtitle-text">Getting your workspace ready</span>
          <span className="startup-splash__rule startup-splash__rule--right" aria-hidden="true" />
        </p>

        <span className="startup-splash__track">
          <span className="startup-splash__track-fill" />
          <span className="startup-splash__track-spark" />
        </span>
      </div>
    </div>
  )
}
