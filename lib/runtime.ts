/**
 * Runtime detectors for the packaged apps.
 *
 * These are deliberately tiny and synchronous: they run during hydration to
 * pick native-only behaviour (no cookie notice, larger hit areas, Android
 * keyboard/inset handling).
 */

interface TauriWindow extends Window {
  __TAURI_INTERNALS__?: unknown
  __TAURI__?: unknown
}

export function isTauriApp(): boolean {
  if (typeof window === 'undefined') return false
  const candidate = window as TauriWindow
  return Boolean(candidate.__TAURI_INTERNALS__ ?? candidate.__TAURI__)
}

export function isAndroid(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android/i.test(navigator.userAgent)
}

/** Coarse-pointer check that also works during the first render. */
export function prefersTouch(): boolean {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0)
  )
}
