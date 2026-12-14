'use client'

import { useEffect } from 'react'
import { handleBackPress } from '@/lib/mobile/back-stack'
import { isAndroid, isTauriApp, prefersTouch } from '@/lib/runtime'

declare global {
  interface Window {
    __mindvizBack?: () => boolean
    /** Android host bridge (see MainActivity.kt). */
    MindVizHost?: {
      setThemeDark?: (dark: boolean) => void
    }
  }
}

const EDITABLE_SELECTOR = 'input, textarea, select'
const KEYBOARD_THRESHOLD = 120

function isEditable(element: Element | null): boolean {
  if (!element || !(element instanceof HTMLElement)) return false
  return element.matches(EDITABLE_SELECTOR)
}

/**
 * App-wide mobile environment.
 *
 * - Publishes the *visible* viewport height as `--app-height` so the shell
 *   never hides under a keyboard or a collapsing browser bar.
 * - Flags keyboard/input state for CSS (the tab bar and docked toolbars react
 *   to it) and publishes `--keyboard-inset` for floating controls.
 * - Exposes the back-handler stack to the Android host (`window.__mindvizBack`).
 * - Tags the document so native-only and touch-only CSS can opt in.
 */
export default function MobileEnvironment() {
  useEffect(() => {
    const root = document.documentElement
    const aborter = new AbortController()
    const { signal } = aborter

    root.dataset.touch = prefersTouch() ? 'true' : 'false'
    root.dataset.native = isTauriApp() ? 'true' : 'false'
    root.dataset.platform = isAndroid() ? 'android' : 'web'

    let baseline = window.innerHeight
    let frame = 0

    const visibleHeight = () => {
      const visual = window.visualViewport
      if (!visual) return window.innerHeight
      return Math.min(window.innerHeight, visual.height + visual.offsetTop)
    }

    const measure = () => {
      frame = 0
      const focused = isEditable(document.activeElement)
      const visible = Math.round(visibleHeight())

      // Only remember a new baseline while no field is focused; otherwise the
      // shrinking height caused by the keyboard would look like a resize.
      if (!focused) baseline = Math.max(baseline, window.innerHeight)

      const keyboard = focused ? Math.max(0, Math.round(baseline - visible)) : 0
      const keyboardOpen = keyboard > KEYBOARD_THRESHOLD

      root.style.setProperty('--app-height', `${visible}px`)
      root.style.setProperty('--keyboard-inset', `${keyboard}px`)
      root.dataset.inputFocused = focused ? 'true' : 'false'
      if (keyboardOpen) root.dataset.keyboardOpen = 'true'
      else delete root.dataset.keyboardOpen
    }

    const scheduleMeasure = () => {
      if (frame) return
      frame = window.requestAnimationFrame(measure)
    }

    measure()

    window.addEventListener('resize', scheduleMeasure, { signal })
    window.addEventListener('orientationchange', scheduleMeasure, { signal })
    window.addEventListener('pageshow', scheduleMeasure, { signal })
    document.addEventListener('focusin', scheduleMeasure, { signal })
    document.addEventListener('focusout', scheduleMeasure, { signal })
    window.visualViewport?.addEventListener('resize', scheduleMeasure, { signal })
    window.visualViewport?.addEventListener('scroll', scheduleMeasure, { signal })

    // Keep a focused field visible above the keyboard in nested scroll panes.
    document.addEventListener(
      'focusin',
      (event) => {
        const element = event.target
        if (!(element instanceof HTMLElement) || !element.matches(EDITABLE_SELECTOR)) return
        window.setTimeout(() => {
          if (document.activeElement !== element) return
          const rect = element.getBoundingClientRect()
          const bottom = visibleHeight()
          if (rect.bottom > bottom - 16 || rect.top < 8) {
            element.scrollIntoView({
              block: 'center',
              behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
            })
          }
        }, 320)
      },
      { signal },
    )

    // The Android host calls this. Returning false lets it finish the activity.
    const backHandler = () => handleBackPress()
    window.__mindvizBack = backHandler

    // Tell the native host which way the status/navigation bar icons should
    // point. The web theme can differ from the system theme.
    const syncNativeTheme = () => {
      try {
        window.MindVizHost?.setThemeDark?.(root.classList.contains('dark'))
      } catch {
        /* no host bridge (web, desktop) */
      }
    }
    syncNativeTheme()
    const themeObserver = new MutationObserver(syncNativeTheme)
    themeObserver.observe(root, { attributes: true, attributeFilter: ['class'] })

    return () => {
      aborter.abort()
      themeObserver.disconnect()
      if (frame) window.cancelAnimationFrame(frame)
      root.style.removeProperty('--app-height')
      root.style.removeProperty('--keyboard-inset')
      delete root.dataset.keyboardOpen
      delete root.dataset.inputFocused
      if (window.__mindvizBack === backHandler) delete window.__mindvizBack
    }
  }, [])

  return null
}
