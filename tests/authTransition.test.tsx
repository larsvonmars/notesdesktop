import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthTransitionLayer from '@/components/auth/AuthTransitionLayer'
import {
  AUTH_TRANSITION_ACTIVE_CLASS,
  AUTH_TRANSITION_COVER_MS,
  AUTH_TRANSITION_EXIT_MS,
  AUTH_TRANSITION_LEAVING_CLASS,
  AUTH_TRANSITION_MIN_VISIBLE_MS,
  AUTH_TRANSITION_REVEAL_HOLD_MS,
  beginAuthTransition,
  completeAuthTransition,
} from '@/lib/auth-transition'
import { STARTUP_REVEAL_CLASS } from '@/lib/startup'

function hasClass(name: string): boolean {
  return document.documentElement.classList.contains(name)
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('beginAuthTransition without a cover', () => {
  afterEach(() => {
    completeAuthTransition()
  })

  it('runs the navigation callback straight away', async () => {
    const onCovered = vi.fn()
    await beginAuthTransition('sign-in', { onCovered })
    expect(onCovered).toHaveBeenCalledTimes(1)
  })

  it('propagates a failed callback', async () => {
    await expect(
      beginAuthTransition('sign-out', {
        onCovered: () => {
          throw new Error('sign-out failed')
        },
      }),
    ).rejects.toThrow('sign-out failed')
  })
})

describe('auth transition cover', () => {
  const roots: Array<ReturnType<typeof createRoot>> = []

  const mountLayer = (): HTMLElement => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    roots.push(root)
    act(() => {
      root.render(<AuthTransitionLayer />)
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
    completeAuthTransition()
    vi.useRealTimers()
    document.documentElement.className = ''
    document.body.innerHTML = ''
  })

  it('covers navigation, keeps a minimum beat, then lifts into the workspace', async () => {
    const container = mountLayer()

    const onCovered = vi.fn()
    let settled = false

    act(() => {
      const transition = beginAuthTransition('sign-in', { onCovered })
      void transition.then(() => {
        settled = true
      })
    })

    expect(container.querySelector('.auth-transition')).not.toBeNull()
    expect(container.textContent).toContain('Welcome back')
    expect(container.textContent).toContain('Opening your workspace')
    expect(hasClass(AUTH_TRANSITION_ACTIVE_CLASS)).toBe(true)

    // Navigation happens under the cover.
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_COVER_MS)
      await flushMicrotasks()
    })
    expect(onCovered).toHaveBeenCalledTimes(1)

    // The cover does not lift while the scene is still being read.
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_MIN_VISIBLE_MS - AUTH_TRANSITION_COVER_MS - 10)
      await flushMicrotasks()
    })
    expect(hasClass(AUTH_TRANSITION_LEAVING_CLASS)).toBe(false)
    expect(settled).toBe(false)

    // The lift starts at the minimum visible time and hands the workspace its
    // entrance animation.
    await act(async () => {
      vi.advanceTimersByTime(10)
      await flushMicrotasks()
    })
    expect(hasClass(AUTH_TRANSITION_ACTIVE_CLASS)).toBe(false)
    expect(hasClass(AUTH_TRANSITION_LEAVING_CLASS)).toBe(true)
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_EXIT_MS)
      await flushMicrotasks()
    })
    expect(container.querySelector('.auth-transition')).toBeNull()
    expect(hasClass(AUTH_TRANSITION_LEAVING_CLASS)).toBe(false)
    expect(settled).toBe(true)

    // The workspace keeps its entrance window a little longer than the cover.
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(true)
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_REVEAL_HOLD_MS)
      await flushMicrotasks()
    })
    expect(hasClass(STARTUP_REVEAL_CLASS)).toBe(false)
  })

  it('holds the cover until slow work behind it finishes', async () => {
    const container = mountLayer()

    let releaseCovered: () => void = () => {}
    const onCovered = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseCovered = resolve
        }),
    )

    act(() => {
      void beginAuthTransition('sign-out', { onCovered })
    })

    expect(container.textContent).toContain('Signing out')
    expect(container.textContent).toContain('See you next time')

    // Well past the minimum beat, but the session clear is still running.
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_COVER_MS + 1000)
      await flushMicrotasks()
    })
    expect(onCovered).toHaveBeenCalledTimes(1)
    expect(hasClass(AUTH_TRANSITION_LEAVING_CLASS)).toBe(false)

    await act(async () => {
      releaseCovered()
      await flushMicrotasks()
    })
    expect(hasClass(AUTH_TRANSITION_LEAVING_CLASS)).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_EXIT_MS)
      await flushMicrotasks()
    })
    expect(container.querySelector('.auth-transition')).toBeNull()
  })

  it('does not stack a second cover while one is active', async () => {
    const container = mountLayer()

    const first = vi.fn()
    const second = vi.fn()

    await act(async () => {
      void beginAuthTransition('sign-in', { onCovered: first })
      void beginAuthTransition('sign-out', { onCovered: second })
      await flushMicrotasks()
    })

    expect(second).toHaveBeenCalledTimes(1)

    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_COVER_MS)
      await flushMicrotasks()
    })
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_MIN_VISIBLE_MS)
      await flushMicrotasks()
    })
    await act(async () => {
      vi.advanceTimersByTime(AUTH_TRANSITION_EXIT_MS)
      await flushMicrotasks()
    })

    expect(first).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.auth-transition')).toBeNull()
  })
})
