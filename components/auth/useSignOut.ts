'use client'

import { useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/lib/auth-context'
import { beginAuthTransition } from '@/lib/auth-transition'

/**
 * Sign out through the branded auth cover.
 *
 * The cover rises first, then the session is cleared and the login page is
 * pushed behind it; the cover lifts over the login page, which then plays its
 * own entrance. Resolves `true` when the hand-off completed, `false` when the
 * session could not be cleared (the cover still closes, so nobody is stuck).
 *
 * Use this instead of `useAuth().signOut` for anything the user initiates.
 */
export function useSignOut(): () => Promise<boolean> {
  const { signOut } = useAuth()
  const router = useRouter()
  const pendingRef = useRef(false)

  return useCallback(async (): Promise<boolean> => {
    if (pendingRef.current) return false
    pendingRef.current = true

    try {
      await beginAuthTransition('sign-out', {
        onCovered: async () => {
          await signOut()
          router.push('/login?signedOut=1')
        },
      })
      return true
    } catch {
      return false
    } finally {
      pendingRef.current = false
    }
  }, [signOut, router])
}
