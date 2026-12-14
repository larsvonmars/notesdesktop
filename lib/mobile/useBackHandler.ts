'use client'

import { useEffect, useRef } from 'react'
import { pushBackHandler } from './back-stack'

/**
 * Route the platform back gesture to `handler` while `enabled`.
 *
 * The callback is read through a ref so inline handlers do not re-register on
 * every render (which would also reorder the stack).
 */
export function useBackHandler(handler: () => boolean | void, enabled = true): void {
  const handlerRef = useRef(handler)

  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    if (!enabled) return
    return pushBackHandler(() => handlerRef.current())
  }, [enabled])
}
