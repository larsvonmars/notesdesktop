'use client'

import { useEffect, useState } from 'react'

const MOBILE_BREAKPOINT = 768
const SHORT_VIEWPORT_HEIGHT = 560
const LANDSCAPE_MAX_WIDTH = 1024

/**
 * True when the app should use its phone layout.
 *
 * Width alone is not enough: a phone in landscape is 800–900px wide but only
 * ~400px tall, and the desktop shell (a 288px navigator plus a page header)
 * leaves almost no room to work. Short landscape windows therefore use the
 * phone layout too, while tablets (which are never this short) do not.
 *
 * The same condition lives in `app/styles/mobile.css` and must stay in sync.
 */
export function usesMobileLayout(width: number, height: number): boolean {
  return width < MOBILE_BREAKPOINT || (height <= SHORT_VIEWPORT_HEIGHT && width <= LANDSCAPE_MAX_WIDTH)
}

function readMobileLayout(): boolean {
  if (typeof window === 'undefined') return false
  return usesMobileLayout(window.innerWidth, window.innerHeight)
}

/**
 * Detects a phone-sized viewport (or a short landscape window).
 *
 * This is intentionally *width (+ height) only*. Touch capability must not
 * decide the layout: an iPad or a touch-screen laptop is wide enough for the
 * rail and the library, and treating it as "mobile" used to hide every
 * navigation control. Use {@link useTouchMode} when you need finger-sized
 * targets.
 */
export function useIsMobile(): boolean {
  // Initialize from the viewport so the first client paint already matches the
  // layout (avoids a desktop→mobile flash inside the Tauri webview).
  const [isMobile, setIsMobile] = useState(readMobileLayout)

  useEffect(() => {
    const check = () => {
      setIsMobile(readMobileLayout())
    }

    check()

    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    mql.addEventListener('change', check)
    window.addEventListener('resize', check)
    window.addEventListener('orientationchange', check)

    return () => {
      mql.removeEventListener('change', check)
      window.removeEventListener('resize', check)
      window.removeEventListener('orientationchange', check)
    }
  }, [])

  return isMobile
}

const TABLET_MIN = 768
const TABLET_MAX = 1023

/**
 * Detects tablet-sized screens (768–1023px).
 * Returns false on phones and full desktops.
 */
export function useIsTablet(): boolean {
  const [isTablet, setIsTablet] = useState(false)

  useEffect(() => {
    const check = () => {
      setIsTablet(
        window.innerWidth >= TABLET_MIN && window.innerWidth < TABLET_MAX
      )
    }

    check()

    const mqMin = window.matchMedia(`(min-width: ${TABLET_MIN}px)`)
    const mqMax = window.matchMedia(`(max-width: ${TABLET_MAX}px)`)
    const handler = () => check()
    mqMin.addEventListener('change', handler)
    mqMax.addEventListener('change', handler)
    window.addEventListener('resize', handler)

    return () => {
      mqMin.removeEventListener('change', handler)
      mqMax.removeEventListener('change', handler)
      window.removeEventListener('resize', handler)
    }
  }, [])

  return isTablet
}

/**
 * Detects a touch-first input device (finger/stylus driven).
 *
 * Unlike `useIsMobile` this deliberately ignores viewport width, so it stays
 * `true` on large tablets and touch laptops where the UI still needs
 * finger-sized targets and gesture-based navigation.
 */
export function useTouchMode(): boolean {
  const [isTouch, setIsTouch] = useState(false)

  useEffect(() => {
    const check = () => {
      const coarse = window.matchMedia('(pointer: coarse)').matches
      const touchPoints =
        typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0
      setIsTouch(coarse || touchPoints)
    }

    check()

    // Pointer capabilities change when a stylus/mouse is connected or removed
    const mql = window.matchMedia('(pointer: coarse)')
    const handler = () => check()
    mql.addEventListener('change', handler)
    window.addEventListener('resize', handler)

    return () => {
      mql.removeEventListener('change', handler)
      window.removeEventListener('resize', handler)
    }
  }, [])

  return isTouch
}

/**
 * Detects compact screens (phone or tablet, < 1024px).
 * Useful when you need a single boolean for "not a full desktop".
 */
export function useIsCompact(): boolean {
  const [isCompact, setIsCompact] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 1024
  )

  useEffect(() => {
    const check = () => setIsCompact(window.innerWidth < 1024)
    check()
    const mql = window.matchMedia('(max-width: 1023px)')
    const handler = () => check()
    mql.addEventListener('change', handler)
    window.addEventListener('resize', handler)
    return () => {
      mql.removeEventListener('change', handler)
      window.removeEventListener('resize', handler)
    }
  }, [])

  return isCompact
}
