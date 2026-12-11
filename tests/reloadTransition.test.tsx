import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReloadTransition from '@/components/shell/ReloadTransition'
import {
  STARTUP_RELOAD_PENDING_CLASS,
  STARTUP_REVEAL_CLASS,
  STARTUP_SPLASH_BOOT_SCRIPT,
  STARTUP_SPLASH_PENDING_CLASS,
  STARTUP_SPLASH_SESSION_KEY,
} from '@/lib/startup'

function createMemoryStorage(): Storage {
  const entries = new Map<string, string>()
  return {
    get length() {
      return entries.size
    },
    clear: () => entries.clear(),
    getItem: (key: string) => (entries.has(key) ? (entries.get(key) as string) : null),
    key: (index: number) => Array.from(entries.keys())[index] ?? null,
    removeItem: (key: string) => entries.delete(key),
    setItem: (key: string, value: string) => entries.set(key, String(value)),
  } as Storage
}

function runBootScript(): void {
  new Function(STARTUP_SPLASH_BOOT_SCRIPT)()
}

function hasClass(name: string): boolean {
  return document.documentElement.classList.contains(name)
}

describe('reload boot flag', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createMemoryStorage())
    document.documentElement.className = ''
    window.history.replaceState({}, '', '/dashboard')
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.documentElement.className = ''
    window.history.replaceState({}, '', '/')
  })

  it('flags a document reload, even after the splash already played', () => {
    window.sessionStorage.setItem(STARTUP_SPLASH_SESSION_KEY, 'played')
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as unknown as PerformanceEntry,
    ])

    runBootScript()

    expect(hasClass(STARTUP_RELOAD_PENDING_CLASS)).toBe(true)
    expect(hasClass(STARTUP_SPLASH_PENDING_CLASS)).toBe(false)
  })

  it('still plays the splash for a first navigation in the session', () => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'navigate' } as unknown as PerformanceEntry,
    ])

    runBootScript()

    expect(hasClass(STARTUP_SPLASH_PENDING_CLASS)).toBe(true)
    expect(hasClass(STARTUP_RELOAD_PENDING_CLASS)).toBe(false)
  })

  it('leaves public pages alone on reload', () => {
    window.history.replaceState({}, '', '/share?token=note-1')
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type: 'reload' } as unknown as PerformanceEntry,
    ])

    runBootScript()

    expect(hasClass(STARTUP_RELOAD_PENDING_CLASS)).toBe(false)
  })
})

describe('reload cover', () => {
  const roots: Array<ReturnType<typeof createRoot>> = []

  const mountCover = (): HTMLElement => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => {
      root.render(<ReloadTransition />)
    })
    return container
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.documentElement.className = ''
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true
  })

  afterEach(() => {
    act(() => {
      roots.forEach((root) => root.unmount())
    })
    roots.length = 0
    vi.useRealTimers()
    document.documentElement.className = ''
    document.body.innerHTML = ''
  })

  it('renders the shared brand cover with reload copy', () => {
    const html = renderToStaticMarkup(<ReloadTransition />)

    expect(html).toContain('role="status"')
    expect(html).toContain('Reloading MindViz Notes')
    expect(html).toContain('Reloading')
    expect(html).toContain('Refreshing your workspace')
    expect(html).toContain('brand-cover__tile')
    expect(html.match(/brand-cover__node/g)).toHaveLength(5)
  })

  it('lifts into the workspace, then removes itself', () => {
    document.documentElement.classList.add(STARTUP_RELOAD_PENDING_CLASS)
    const container = mountCover()

    expect(container.querySelector('.reload-transition')).not.toBeNull()

    // The workspace starts its entrance as the cover dissolves.
    act(() => {
      vi.advanceTimersByTime(900)
    })
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(true)

    act(() => {
      vi.advanceTimersByTime(430)
    })
    expect(container.querySelector('.reload-transition')).toBeNull()
    expect(hasClass(STARTUP_RELOAD_PENDING_CLASS)).toBe(false)
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(true)

    // The reveal window outlives the cover.
    act(() => {
      vi.advanceTimersByTime(570)
    })
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(false)
  })

  it('stays out of the way when the reload flag is absent', () => {
    const container = mountCover()

    act(() => {
      vi.advanceTimersByTime(5000)
    })

    expect(container.querySelector('.reload-transition')).not.toBeNull()
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(false)
  })
})
