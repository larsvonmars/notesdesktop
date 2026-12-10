import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StartupSplash from '@/components/shell/StartupSplash'
import {
  STARTUP_REVEAL_CLASS,
  STARTUP_SPLASH_BOOT_SCRIPT,
  STARTUP_SPLASH_PENDING_CLASS,
  STARTUP_SPLASH_SESSION_KEY,
  hasPlayedStartupSplash,
  markStartupSplashPlayed,
} from '@/lib/startup'

/**
 * As in `workspacePreferences.test.ts`, Node's experimental storage can shadow
 * happy-dom's, so the real API is stubbed with an in-memory implementation.
 */
function createMemoryStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() {
      return entries.size
    },
    clear: () => {
      entries.clear()
    },
    getItem: (key: string) => (entries.has(key) ? (entries.get(key) as string) : null),
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key: string) => {
      entries.delete(key)
    },
    setItem: (key: string, value: string) => {
      entries.set(key, String(value))
    },
  } as Storage
}

/** Run the pre-paint boot script the way the browser would. */
function runBootScript(): void {
  new Function(STARTUP_SPLASH_BOOT_SCRIPT)()
}

function pending(): boolean {
  return document.documentElement.classList.contains(STARTUP_SPLASH_PENDING_CLASS)
}

describe('startup splash', () => {
  it('announces startup and renders the whole scene', () => {
    const html = renderToStaticMarkup(<StartupSplash />)

    expect(html).toContain('role="status"')
    expect(html).toContain('Starting MindViz Notes')
    expect(html).toContain('MindViz Notes')
    expect(html).toContain('Getting your workspace ready')

    // Mark, opening mind map, wordmark and progress are all present.
    expect(html).toContain('startup-splash__stroke')
    expect(html.match(/startup-splash__node/g)).toHaveLength(5)
    expect(html.match(/startup-splash__link/g)).toHaveLength(5)
    expect(html.match(/startup-splash__satellite/g)).toHaveLength(5)
    expect(html.match(/startup-splash__letter/g)).toHaveLength(13)
    expect(html).toContain('startup-splash__track-spark')
    expect(html).toContain('startup-splash__pulse')
  })

  it('remembers that the animation already played', () => {
    vi.stubGlobal('sessionStorage', createMemoryStorage())

    expect(hasPlayedStartupSplash()).toBe(false)

    markStartupSplashPlayed()

    expect(hasPlayedStartupSplash()).toBe(true)
    expect(window.sessionStorage.getItem(STARTUP_SPLASH_SESSION_KEY)).toBe('played')

    // A second mark is harmless (Strict Mode runs effects twice in dev).
    markStartupSplashPlayed()
    expect(hasPlayedStartupSplash()).toBe(true)
  })
})

describe('startup splash boot script', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createMemoryStorage())
    document.documentElement.className = ''
    window.history.replaceState({}, '', '/dashboard')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.documentElement.className = ''
    window.history.replaceState({}, '', '/')
  })

  it('flags a fresh app entry before paint', () => {
    runBootScript()
    expect(pending()).toBe(true)
  })

  it('treats nested app routes such as trailing-slash paths as app entries', () => {
    window.history.replaceState({}, '', '/dashboard/')
    runBootScript()
    expect(pending()).toBe(true)
  })

  it('leaves public pages alone', () => {
    window.history.replaceState({}, '', '/share?token=note-1')
    runBootScript()
    expect(pending()).toBe(false)

    window.history.replaceState({}, '', '/oauth/consent?client_id=abc')
    runBootScript()
    expect(pending()).toBe(false)
  })

  it('does not replay later in the same session', () => {
    markStartupSplashPlayed()
    window.history.replaceState({}, '', '/')
    runBootScript()
    expect(pending()).toBe(false)
  })
})

describe('startup splash timeline', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('sessionStorage', createMemoryStorage())
    document.documentElement.className = ''
    document.documentElement.classList.add(STARTUP_SPLASH_PENDING_CLASS)
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.documentElement.className = ''
    document.body.innerHTML = ''
  })

  it('plays, hands off to the workspace, then cleans up', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<StartupSplash />)
    })

    expect(container.querySelector('.startup-splash')).not.toBeNull()
    expect(window.sessionStorage.getItem(STARTUP_SPLASH_SESSION_KEY)).toBe('played')

    // The workspace hand-off starts while the stage is still dissolving.
    act(() => {
      vi.advanceTimersByTime(1900)
    })
    expect(document.documentElement.classList.contains(STARTUP_REVEAL_CLASS)).toBe(true)
    expect(document.documentElement.classList.contains(STARTUP_SPLASH_PENDING_CLASS)).toBe(true)

    // The layer is gone at the end of the timeline.
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(document.documentElement.classList.contains(STARTUP_SPLASH_PENDING_CLASS)).toBe(false)
    expect(container.querySelector('.startup-splash')).toBeNull()

    // The hand-off window closes afterwards.
    act(() => {
      vi.advanceTimersByTime(800)
    })
    expect(document.documentElement.classList.contains(STARTUP_REVEAL_CLASS)).toBe(false)

    act(() => root.unmount())
    container.remove()
  })

  it('does nothing when this session already played', () => {
    markStartupSplashPlayed()

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(<StartupSplash />)
    })
    act(() => {
      vi.advanceTimersByTime(5000)
    })

    expect(document.documentElement.classList.contains(STARTUP_REVEAL_CLASS)).toBe(false)
    expect(document.documentElement.classList.contains(STARTUP_SPLASH_PENDING_CLASS)).toBe(true)
    expect(container.querySelector('.startup-splash')).not.toBeNull()

    act(() => root.unmount())
    container.remove()
  })
})
