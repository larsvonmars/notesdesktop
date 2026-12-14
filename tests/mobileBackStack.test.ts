import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  backHandlerCount,
  handleBackPress,
  pushBackHandler,
  resetBackHandlers,
} from '@/lib/mobile/back-stack'

describe('mobile back stack', () => {
  afterEach(() => resetBackHandlers())

  it('does nothing when no handler is registered', () => {
    expect(handleBackPress()).toBe(false)
    expect(backHandlerCount()).toBe(0)
  })

  it('runs the most recently pushed handler first', () => {
    const calls: string[] = []
    pushBackHandler(() => {
      calls.push('sheet')
      return true
    })
    pushBackHandler(() => {
      calls.push('dialog')
      return true
    })

    expect(handleBackPress()).toBe(true)
    expect(calls).toEqual(['dialog'])
  })

  it('falls through handlers that opt out with false', () => {
    const outer = vi.fn(() => true)
    pushBackHandler(outer)
    pushBackHandler(() => false)

    expect(handleBackPress()).toBe(true)
    expect(outer).toHaveBeenCalledTimes(1)
  })

  it('removes a handler when its unsubscribe runs', () => {
    const outer = vi.fn(() => true)
    pushBackHandler(outer)
    const unsubscribe = pushBackHandler(() => true)

    unsubscribe()
    expect(backHandlerCount()).toBe(1)
    handleBackPress()
    expect(outer).toHaveBeenCalledTimes(1)
  })

  it('reports an unhandled press so Android can leave the app', () => {
    pushBackHandler(() => false)
    expect(handleBackPress()).toBe(false)
  })

  it('does not trip over a throwing handler', () => {
    const outer = vi.fn(() => true)
    pushBackHandler(outer)
    pushBackHandler(() => {
      throw new Error('boom')
    })

    expect(handleBackPress()).toBe(true)
    expect(outer).toHaveBeenCalledTimes(1)
  })
})
