'use client'

import { useState, useEffect } from 'react'
import { Cookie } from 'lucide-react'

export default function CookieConsentBanner() {
  const [accepted, setAccepted] = useState(true)

  useEffect(() => {
    const stored = localStorage.getItem('cookie-consent')
    if (!stored) setAccepted(false)
  }, [])

  if (accepted) return null

  return (
    <div
      className="fixed inset-x-0 bottom-[calc(var(--mobile-bar-height)+var(--sab))] z-50 border-t border-border bg-surface-solid px-4 py-3 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-[21rem] sm:rounded-lg sm:border sm:shadow-md"
      style={{ paddingBottom: 'calc(0.75rem + var(--sab))' }}
      role="region"
      aria-label="Cookie notice"
    >
      <div className="flex items-center gap-3">
        <span
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-surface-sunken text-muted sm:flex"
          aria-hidden
        >
          <Cookie size={14} strokeWidth={1.8} />
        </span>
        <p className="min-w-0 flex-1 text-xs leading-5 text-muted">
          One essential cookie keeps you signed in. No tracking.
        </p>
        <button
          onClick={() => {
            localStorage.setItem('cookie-consent', 'true')
            setAccepted(true)
          }}
          className="h-11 shrink-0 rounded-md bg-accent px-4 text-[13px] font-medium text-accent-foreground transition-colors duration-150 hover:bg-accent-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:h-8 sm:px-3 sm:text-xs"
          type="button"
        >
          Got it
        </button>
      </div>
    </div>
  )
}
