'use client'

import { useEffect, useState } from 'react'
import {
  STARTUP_RELOAD_PENDING_CLASS,
  STARTUP_REVEAL_CLASS,
} from '@/lib/startup'

/**
 * Reload cover timeline, mirrored by `app/styles/auth-transition.css`:
 * the shared brand-cover scene plays from first paint, the workspace reveal
 * starts as the cover dissolves, and the layer is dropped once it is gone.
 */
const TIMELINE_MS = 1250
const REVEAL_AT_MS = 900
const REVEAL_HOLD_MS = 1000
const UNMOUNT_GRACE_MS = 80
const REDUCED_MOTION_HIDE_MS = 420

const MARK_NODES = [
  { cx: 7.5, cy: 25.5, delay: 0.14 },
  { cx: 11.5, cy: 8.5, delay: 0.22 },
  { cx: 16, cy: 18, delay: 0.3 },
  { cx: 20.5, cy: 8.5, delay: 0.38 },
  { cx: 24.5, cy: 25.5, delay: 0.46 },
]

/**
 * Shown when the document was reloaded (F5 / ⌘R / WebView reload) instead of
 * freshly opened. The boot script in `app/layout.tsx` detects the navigation
 * type before first paint and adds `startup-reload-pending`, so this layer is
 * already covering the screen while the app boots again. Once the scene has
 * played, it hands over to the workspace and removes itself.
 */
export default function ReloadTransition() {
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    const root = document.documentElement
    if (!root.classList.contains(STARTUP_RELOAD_PENDING_CLASS)) return

    const reduceMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const timers: ReturnType<typeof setTimeout>[] = []

    if (!reduceMotion) {
      // Let the workspace panes slide in as the cover lifts.
      timers.push(
        setTimeout(() => {
          root.classList.add(STARTUP_REVEAL_CLASS)
        }, REVEAL_AT_MS),
      )
      timers.push(
        setTimeout(() => {
          root.classList.remove(STARTUP_REVEAL_CLASS)
        }, REVEAL_AT_MS + REVEAL_HOLD_MS),
      )
    }

    timers.push(
      setTimeout(
        () => {
          root.classList.remove(STARTUP_RELOAD_PENDING_CLASS)
          setVisible(false)
        },
        reduceMotion ? REDUCED_MOTION_HIDE_MS : TIMELINE_MS + UNMOUNT_GRACE_MS,
      ),
    )

    return () => {
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [])

  if (!visible) return null

  return (
    <div className="reload-transition" role="status" aria-live="polite">
      <span className="sr-only">Reloading MindViz Notes…</span>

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

        <p className="brand-cover__title">Reloading</p>
        <p className="brand-cover__caption">Refreshing your workspace</p>

        <span className="brand-cover__track">
          <span className="brand-cover__fill" />
        </span>
      </div>
    </div>
  )
}
